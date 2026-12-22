#!/usr/bin/env node
/**
 * Entorno de simulación de Calico (plan 13.2, PE.1 y PE.2).
 *
 * Todo corre en la máquina: base `calico_sim` en el contenedor calico-pg
 * (puerto 5433), la página con `next build` + `next start` en el puerto 3100 y
 * los pagos en el SANDBOX de Wompi. Nunca escribe en el RDS: lo único que hace
 * contra él es leer su estructura (`db --estructura=rds`), igual que la prueba
 * en seco de las migraciones.
 *
 *   node scripts/sim/sim.mjs db [--estructura=rds|schema]  base nueva + semilla
 *   node scripts/sim/sim.mjs migrar <carpeta>              aplica prisma/migrations/<carpeta> a calico_sim
 *   node scripts/sim/sim.mjs build                         next build con el entorno de simulación
 *   node scripts/sim/sim.mjs start | parar | reiniciar     página en :3100 (en segundo plano)
 *   node scripts/sim/sim.mjs foto <nombre>                 foto de cifras -> scripts/sim/out/<nombre>.json
 *   node scripts/sim/sim.mjs comparar <a> <b> [--sin=texto] [--todas]
 *                                                         diferencias entre dos fotos (sale con 1 si hay)
 *   node scripts/sim/sim.mjs reservar [--estudiante=1] [--tutor=1] [--materia=SIMU2001]
 *                            [--horas=1] [--cupon=CODIGO] [--grupo=N] [--tarjeta=aprobada|rechazada]
 *   node scripts/sim/sim.mjs comprar [--horas=8] [--estudiante=1] [--tutor=1] [--materia=SIMU2001]
 *                            [--tarjeta=aprobada|rechazada] [--sin-confirmar]
 *                                                         compra un paquete prepagado (--sin-confirmar: solo cobra)
 *   node scripts/sim/sim.mjs agendar [--estudiante=1] [--horas=1] [--veces=1]
 *                                                         agenda con las horas de su último paquete prepagado
 *   node scripts/sim/sim.mjs pagar --tutor=N                le paga al tutor N lo pagable (como el admin) y muestra Dinero
 *   node scripts/sim/sim.mjs sql "<consulta>"              consulta contra calico_sim
 *   node scripts/sim/sim.mjs api <METODO> <ruta> [--como=sim-tutor1|anonimo] [--cuerpo='{"a":1}']
 *                                                         llama a la página como esa persona (por defecto, anónimo)
 *
 * Las métricas del admin se guardan 5 minutos en memoria: después de cambiar
 * datos, `reiniciar` antes de sacar una foto.
 *
 * `start` levanta también un S3 falso en 127.0.0.1 (scripts/sim/s3-falso.mjs)
 * para que los comprobantes "existan"; la página nunca habla con el S3 real.
 */

import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pg = require('pg');
const jwt = require('jsonwebtoken');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'scripts/sim/out');
const NEXT_BIN = path.join(ROOT, 'node_modules/next/dist/bin/next');
const PRISMA_BIN = path.join(ROOT, 'node_modules/prisma/build/index.js');
const BUILD_MARK = path.join(ROOT, '.next/SIM_BUILD');
const PID_FILE = path.join(OUT, 'server.pid');
const LOG_FILE = path.join(OUT, 'server.log');
const S3_PID_FILE = path.join(OUT, 's3.pid');
const S3_LOG_FILE = path.join(OUT, 's3.log');
const S3_PORT = 3199;

const CONTAINER = 'calico-pg';
const DB_NAME = 'calico_sim';
const DB_URL = `postgresql://calico:calico@localhost:5433/${DB_NAME}`;
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const SIM_JWT_SECRET = 'sim-jwt-secret-solo-local-calico-0123456789';
const WOMPI_SANDBOX = 'https://sandbox.wompi.co/v1';
const BOGOTA_OFFSET_H = 5; // UTC−5, sin horario de verano

// Lo que la página recibe en la simulación. Next no pisa una variable que ya
// está en el entorno, aunque esté vacía, así que vacías = apagadas.
const OVERRIDES = {
  DATABASE_URL: DB_URL,
  PRISMA_ACCELERATE_URL: '',
  BREVO_API_KEY: '',
  BREVO_SENDER_EMAIL: '',
  GOOGLE_ADMIN_REFRESH_TOKEN: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  GOOGLE_REDIRECT_URI: '',
  NEXT_PUBLIC_GOOGLE_CLIENT_ID: '',
  CALICO_CALENDAR_ID: '',
  CALENDAR_TOKEN_ENCRYPTION_KEY: '',
  ANTHROPIC_API_KEY: '',
  NEXT_PUBLIC_SENTRY_DSN: '',
  SENTRY_AUTH_TOKEN: '',
  ADMIN_NOTIFICATION_EMAIL: '',
  SUPPORT_EMAIL: '',
  AWS_ACCESS_KEY_ID: 'sim',
  AWS_SECRET_ACCESS_KEY: 'sim',
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`, // el S3 falso de la simulación
  AWS_S3_BUCKET: 'calico-sim',
  MAINTENANCE_MODE: 'false',
  ADMIN_SESSION_ONLY: '',
  NEXT_PUBLIC_APP_TARGET: '',
  API_ORIGIN: '',
  NEXT_PUBLIC_APP_URL: BASE,
  APP_URL: BASE,
  JWT_SECRET: SIM_JWT_SECRET,
  CRON_SECRET: 'sim-cron-secret-solo-local',
  ADMIN_SECRET: 'sim-admin-secret-solo-local',
  PG_POOL_MAX: '5',
  // SIM_PAQUETES=no al compilar: la página como en producción, con la compra apagada.
  NEXT_PUBLIC_PREPAID_PACKAGES: process.env.SIM_PAQUETES === 'no' ? '' : 'true',
  PORT: String(PORT),
};

// ─── utilidades ──────────────────────────────────────────────────────────

function die(msg) {
  console.error(`[sim] ${msg}`);
  process.exit(1);
}

function parseFlags(args) {
  const flags = {};
  const rest = [];
  for (const a of args) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) flags[m[1]] = m[2] ?? true;
    else rest.push(a);
  }
  return { flags, rest };
}

function run(cmd, args, { env = process.env, input, capture = false } = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    env,
    input,
    stdio: capture ? ['pipe', 'pipe', 'pipe'] : [input ? 'pipe' : 'inherit', 'inherit', 'inherit'],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) {
    if (capture) process.stderr.write(res.stderr || '');
    die(`falló: ${cmd} ${args.join(' ')}`);
  }
  return res.stdout;
}

function simEnv() {
  return { ...process.env, ...OVERRIDES };
}

function psql(db, sqlArgs, input) {
  return run('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'calico', '-d', db, '-v', 'ON_ERROR_STOP=1', '-q', ...sqlArgs], { input });
}

async function withDb(fn) {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

function gitInfo() {
  const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  const dirty = spawnSync('git', ['status', '--porcelain', '--', 'src', 'prisma'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  return { head, cambiosSinCommit: dirty ? dirty.split('\n').length : 0 };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─── chequeo de seguridad ────────────────────────────────────────────────

/**
 * Carga el entorno exactamente como lo hará Next (en un proceso aparte, para
 * no ver los valores aquí) y solo devuelve sí/no. Se niega si la base no es
 * calico_sim local, si queda algo vivo que salga a servicios reales o, con
 * `wompi`, si las llaves de Wompi no son de prueba.
 */
function preflight({ wompi = false } = {}) {
  const nextReq = createRequire(require.resolve('next/package.json'));
  const nextEnvPath = nextReq.resolve('@next/env');
  const code = `
    const { loadEnvConfig } = require(${JSON.stringify(nextEnvPath)});
    loadEnvConfig(${JSON.stringify(ROOT)}, false, { info() {}, error() {} });
    const e = process.env;
    let db = {};
    try { const u = new URL(e.DATABASE_URL); db = { host: u.hostname, port: u.port, name: u.pathname.slice(1) }; } catch {}
    console.log(JSON.stringify({
      db,
      accelerate: Boolean(e.PRISMA_ACCELERATE_URL),
      brevo: Boolean(e.BREVO_API_KEY),
      google: Boolean(e.GOOGLE_ADMIN_REFRESH_TOKEN || e.GOOGLE_CLIENT_SECRET || e.CALICO_CALENDAR_ID),
      sentry: Boolean(e.NEXT_PUBLIC_SENTRY_DSN || e.SENTRY_AUTH_TOKEN),
      anthropic: Boolean(e.ANTHROPIC_API_KEY),
      s3Local: (() => { try { return new URL(e.S3_ENDPOINT).hostname === '127.0.0.1'; } catch { return false; } })(),
      awsSim: e.AWS_ACCESS_KEY_ID === 'sim' && e.AWS_SECRET_ACCESS_KEY === 'sim',
      jwtSim: e.JWT_SECRET === ${JSON.stringify(SIM_JWT_SECRET)},
      wompiPublicaDePrueba: (e.WOMPI_PUBLIC_KEY || '').startsWith('pub_test_'),
      wompiPrivadaDePrueba: (e.WOMPI_PRIVATE_KEY || '').startsWith('prv_test_'),
      wompiIntegridadDePrueba: (e.WOMPI_INTEGRITY_SECRET || '').startsWith('test_integrity_'),
    }));
  `;
  const out = run(process.execPath, ['-e', code], { env: simEnv(), capture: true });
  const r = JSON.parse(out.trim().split('\n').pop());
  const problems = [];
  if (!['localhost', '127.0.0.1'].includes(r.db.host) || r.db.port !== '5433' || r.db.name !== DB_NAME) {
    problems.push(`la base no es ${DB_NAME} local (es ${r.db.host}:${r.db.port}/${r.db.name})`);
  }
  for (const k of ['accelerate', 'brevo', 'google', 'sentry', 'anthropic']) {
    if (r[k]) problems.push(`${k} sigue configurado`);
  }
  if (!r.jwtSim) problems.push('JWT_SECRET no es el de la simulación');
  if (!r.s3Local) problems.push('S3_ENDPOINT no es el S3 falso local');
  if (!r.awsSim) problems.push('las llaves de AWS no son las de la simulación');
  if (wompi) {
    if (!r.wompiPublicaDePrueba) problems.push('WOMPI_PUBLIC_KEY no es de prueba (pub_test_)');
    if (!r.wompiPrivadaDePrueba) problems.push('WOMPI_PRIVATE_KEY no es de prueba (prv_test_)');
    if (!r.wompiIntegridadDePrueba) console.warn('[sim] aviso: WOMPI_INTEGRITY_SECRET no empieza por test_integrity_');
  }
  if (problems.length) die(`chequeo de seguridad: ${problems.join('; ')}`);
  console.log(`[sim] chequeo de seguridad OK (base ${r.db.host}:${r.db.port}/${r.db.name}${wompi ? ', Wompi sandbox' : ''})`);
}

// ─── db / migrar ─────────────────────────────────────────────────────────

function cmdDb(flags) {
  const estructura = flags.estructura ?? 'rds';
  if (!['rds', 'schema'].includes(estructura)) die('--estructura debe ser rds o schema');
  fs.mkdirSync(OUT, { recursive: true });

  console.log(`[sim] recreando ${DB_NAME}…`);
  psql('postgres', ['-c', `DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`]);
  psql('postgres', ['-c', `CREATE DATABASE ${DB_NAME}`]);

  // With --estructura rds the table exists only once its migration is on the RDS.
  let hasMaterialRatings = true;
  if (estructura === 'rds') {
    // Solo lectura: Prisma introspecta el RDS (DATABASE_URL de .env) y escribe
    // el SQL que crearía esa estructura en una base vacía.
    console.log('[sim] leyendo la estructura del RDS (solo lectura)…');
    const env = { ...process.env };
    delete env.DATABASE_URL;
    const raw = run(process.execPath, [PRISMA_BIN, 'migrate', 'diff', '--from-empty', '--to-config-datasource', '--script'], { env, capture: true });
    const lines = raw.split('\n');
    const first = lines.findIndex((l) => /^(--|CREATE|ALTER|DO|SET)\b/.test(l));
    if (first < 0) die('migrate diff no devolvió SQL');
    const sql = lines.slice(first).join('\n');
    fs.writeFileSync(path.join(OUT, 'estructura-rds.sql'), sql);
    psql(DB_NAME, ['-f', '-'], sql);
    hasMaterialRatings = sql.includes('"material_ratings"');
  } else {
    run(process.execPath, [PRISMA_BIN, 'db', 'push'], { env: simEnv() });
  }
  // Prisma no introspecta ni crea los CHECK: se vuelven a poner aquí.
  psql(DB_NAME, ['-f', '-'], fs.readFileSync(path.join(ROOT, 'prisma/sql/reviews_session_xor_event.sql'), 'utf8'));
  if (hasMaterialRatings) {
    psql(DB_NAME, ['-f', '-'], fs.readFileSync(path.join(ROOT, 'prisma/sql/material_ratings_checks.sql'), 'utf8'));
  }

  console.log('[sim] sembrando…');
  run(process.execPath, [path.join(ROOT, 'scripts/sim/seed.cjs')], { env: simEnv() });
}

function cmdMigrar([dir]) {
  if (!dir) die('uso: migrar <carpeta de prisma/migrations>');
  const file = path.join(ROOT, 'prisma/migrations', dir, 'migration.sql');
  if (!fs.existsSync(file)) die(`no existe ${file}`);
  psql(DB_NAME, ['-1', '-f', '-'], fs.readFileSync(file, 'utf8'));
  console.log(`[sim] migración ${dir} aplicada a ${DB_NAME} (en una sola transacción)`);
}

// ─── build / start / parar ───────────────────────────────────────────────

function cmdBuild() {
  preflight();
  const env = { ...simEnv(), NODE_OPTIONS: '--max-old-space-size=4096' };
  run(process.execPath, [NEXT_BIN, 'build'], { env });
  fs.writeFileSync(BUILD_MARK, JSON.stringify({ at: new Date().toISOString(), ...gitInfo() }, null, 2));
  console.log('[sim] build listo (marca .next/SIM_BUILD)');
}

function pidFrom(file) {
  if (!fs.existsSync(file)) return null;
  const pid = Number(fs.readFileSync(file, 'utf8'));
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    fs.rmSync(file, { force: true });
    return null;
  }
}

function serverPid() {
  return pidFrom(PID_FILE);
}

function startFakeS3() {
  if (pidFrom(S3_PID_FILE)) return;
  const log = fs.openSync(S3_LOG_FILE, 'a');
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts/sim/s3-falso.mjs'), String(S3_PORT)], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
  });
  fs.writeFileSync(S3_PID_FILE, String(child.pid));
  child.unref();
}

function stopFakeS3() {
  const pid = pidFrom(S3_PID_FILE);
  if (!pid) return;
  process.kill(-pid, 'SIGTERM');
  fs.rmSync(S3_PID_FILE, { force: true });
}

async function cmdStart() {
  if (!fs.existsSync(BUILD_MARK)) die('el build actual no es de simulación: corre `sim build` primero');
  if (serverPid()) die('ya hay una página de simulación corriendo (usa `parar` o `reiniciar`)');
  preflight({ wompi: true });
  fs.mkdirSync(OUT, { recursive: true });
  startFakeS3();
  const log = fs.openSync(LOG_FILE, 'a');
  const child = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(PORT)], {
    cwd: ROOT,
    env: { ...simEnv(), NODE_ENV: 'production' },
    detached: true,
    stdio: ['ignore', log, log],
  });
  fs.writeFileSync(PID_FILE, String(child.pid));
  child.unref();
  for (let i = 0; i < 60; i += 1) {
    await sleep(1000);
    try {
      const res = await fetch(`${BASE}/api/auth/me`);
      if (res.status) {
        const mark = JSON.parse(fs.readFileSync(BUILD_MARK, 'utf8'));
        console.log(`[sim] página arriba en ${BASE} (pid ${child.pid}, build ${mark.head}${mark.cambiosSinCommit ? ` + ${mark.cambiosSinCommit} archivos sin commit` : ''}); log en ${LOG_FILE}`);
        return;
      }
    } catch {
      // todavía no escucha
    }
  }
  die(`la página no respondió en 60 s; mira ${LOG_FILE}`);
}

async function cmdParar() {
  stopFakeS3();
  const pid = serverPid();
  if (!pid) {
    console.log('[sim] no hay página de simulación corriendo');
    return;
  }
  process.kill(-pid, 'SIGTERM');
  for (let i = 0; i < 20 && serverPid(); i += 1) await sleep(500);
  fs.rmSync(PID_FILE, { force: true });
  console.log(`[sim] página detenida (pid ${pid})`);
}

// ─── sesiones firmadas ───────────────────────────────────────────────────

async function loadPeople(client) {
  const { rows } = await client.query(
    `SELECT id, email, role, is_tutor_requested, is_tutor_approved, token_version
       FROM users WHERE email LIKE 'sim-%@sim.local' ORDER BY email`,
  );
  const token = (u) => jwt.sign(
    {
      sub: u.id,
      email: u.email,
      role: u.role,
      isTutorRequested: u.is_tutor_requested,
      isTutorApproved: u.is_tutor_approved,
      tokenVersion: u.token_version ?? 0,
    },
    SIM_JWT_SECRET,
    { expiresIn: '1h' },
  );
  const pick = (prefix) => rows
    .filter((u) => u.email.startsWith(prefix))
    .map((u) => ({ id: u.id, email: u.email, key: u.email.split('@')[0], token: token(u) }));
  return { admins: pick('sim-admin'), tutors: pick('sim-tutor'), students: pick('sim-est') };
}

let adminTurn = 0;
async function api(method, urlPath, { token, body, admins } = {}) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const t = admins ? admins[adminTurn++ % admins.length].token : token;
    const res = await fetch(`${BASE}${urlPath}`, {
      method,
      headers: {
        // Sin token: pedido anónimo, sin cabecera ni cookie.
        ...(t ? { authorization: `Bearer ${t}`, cookie: `calico_auth_token=${t}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      await sleep(admins ? 2000 : 15000);
      continue;
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { _texto: text.slice(0, 200) };
    }
    return { status: res.status, json };
  }
  die(`${method} ${urlPath}: demasiados 429`);
  return null;
}

// ─── foto / comparar ─────────────────────────────────────────────────────

const VOLATILE_KEYS = new Set(['generatedAt', 'cachedAt', 'computedAt', 'now', 'asOf', 'serverTime', 'requestId']);

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const NOW_WINDOW_MS = 15 * 60 * 1000;

/**
 * Quita lo que cambia entre dos fotos sin que cambien las cifras: llaves
 * volátiles, URLs firmadas y marcas de "ahora" (p. ej. el `to` por defecto
 * de Dinero), que quedan como '<ahora>'.
 */
function normalize(value, takenAt = Date.now()) {
  if (Array.isArray(value)) return value.map((v) => normalize(v, takenAt));
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (VOLATILE_KEYS.has(k)) continue;
      out[k] = normalize(value[k], takenAt);
    }
    return out;
  }
  if (typeof value === 'string') {
    if (/X-Amz-Signature=|X-Amz-Credential=/.test(value)) return '<url-firmada>';
    if (ISO_DATETIME.test(value) && Math.abs(Date.parse(value) - takenAt) < NOW_WINDOW_MS) return '<ahora>';
  }
  return value;
}

function bogotaDay(offsetDays = 0) {
  const d = new Date(Date.now() - BOGOTA_OFFSET_H * 3600e3 + offsetDays * 86400e3);
  return d.toISOString().slice(0, 10);
}

function monthStartBogota(offsetMonths = 0) {
  const [y, m] = bogotaDay().split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offsetMonths, 1));
  return d.toISOString().slice(0, 10);
}

async function cmdFoto([name]) {
  if (!name) die('uso: foto <nombre>');
  if (!serverPid()) die('la página de simulación no está corriendo (`sim start`)');
  const shot = await withDb(async (client) => {
    const people = await loadPeople(client);
    const { admins, tutors, students } = people;
    if (!admins.length) die('no hay admins de simulación: corre `sim db`');
    const { rows: sessions } = await client.query(
      `SELECT s.id FROM sessions s JOIN users u ON u.id = s.tutor_id
        WHERE u.email LIKE 'sim-%@sim.local' ORDER BY s.start_timestamp, s.id`,
    );

    const fromIso = `${bogotaDay(-400)}T00:00:00-05:00`;
    const toIso = `${bogotaDay(90)}T00:00:00-05:00`;
    const adminPaths = [
      '/api/admin/metrics/overview',
      '/api/admin/metrics/revenue?months=12',
      `/api/admin/metrics/period?from=${monthStartBogota(-11)}&to=${monthStartBogota(1)}&bucket=month`,
      `/api/admin/metrics/period?from=${monthStartBogota(-2)}&to=${monthStartBogota(1)}&bucket=week`,
      '/api/admin/metrics/profitability?days=365&fresh=1',
      '/api/admin/metrics/top-courses?days=365&limit=20',
      '/api/admin/metrics/active-tutors?days=365&limit=20',
      '/api/admin/metrics/sessions?weeks=52',
      '/api/admin/metrics/retention?days=365&fresh=1',
      '/api/admin/metrics/retention/cohorts?months=12&fresh=1',
      '/api/admin/metrics/event-earnings?months=12',
      '/api/admin/finance/summary',
      `/api/admin/finance/summary?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
      '/api/admin/finance/entries?limit=200',
      '/api/admin/finance/session-refunds',
      '/api/admin/payouts?view=byTutor&payout=pending',
      '/api/admin/payouts?view=byTutor&payout=paid',
      '/api/admin/payouts?view=byTutor&payout=all',
      '/api/admin/payouts?view=flat&payout=all&limit=200',
      '/api/admin/payouts/events',
      '/api/admin/users?role=tutors&limit=200',
      '/api/admin/users?role=students&limit=200',
      '/api/admin/coupons',
      '/api/admin/sessions?limit=100',
      ...[...tutors, ...students].map((u) => `/api/admin/users/${u.id}`),
      ...sessions.map((s) => `/api/admin/sessions/${s.id}`),
    ];

    // Dinero escribe en el libro los movimientos automáticos que falten (GMF,
    // pagos a tutores…) cuando alguien lo abre. Se abre primero para que
    // todas las respuestas de la foto vean el mismo libro.
    const warmUp = await api('GET', '/api/admin/finance/summary', { admins });
    if (warmUp.status !== 200) die(`no pude abrir Dinero antes de la foto: ${warmUp.status}`);

    const respuestas = {};
    for (const p of adminPaths) {
      respuestas[`admin ${p}`] = await api('GET', p, { admins });
    }
    for (const t of tutors) {
      respuestas[`${t.key} /api/tutor/stats`] = await api('GET', '/api/tutor/stats', { token: t.token });
      respuestas[`${t.key} /api/payments/tutor/${t.id}`] = await api('GET', `/api/payments/tutor/${t.id}`, { token: t.token });
      // El mismo perfil visto por su dueño (trae nextPayment) y por alguien sin sesión (no debe traerlo).
      respuestas[`${t.key} /api/tutors/${t.id}`] = await api('GET', `/api/tutors/${t.id}`, { token: t.token });
      respuestas[`anonimo /api/tutors/${t.id}`] = await api('GET', `/api/tutors/${t.id}`);
    }
    for (const s of students) {
      respuestas[`${s.key} /api/payments/student`] = await api('GET', `/api/payments/student/${encodeURIComponent(s.email)}`, { token: s.token });
    }
    return respuestas;
  });

  const errores = Object.entries(shot).filter(([, r]) => r.status >= 400).map(([k, r]) => `${r.status} ${k}`);
  const mark = fs.existsSync(BUILD_MARK) ? JSON.parse(fs.readFileSync(BUILD_MARK, 'utf8')) : null;
  const file = path.join(OUT, `${name}.json`);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ _meta: { tomada: new Date().toISOString(), build: mark, git: gitInfo() }, respuestas: normalize(shot) }, null, 2));
  console.log(`[sim] foto ${name}: ${Object.keys(shot).length} respuestas -> ${path.relative(ROOT, file)}`);
  if (errores.length) console.log(`[sim] respuestas con error (quedan en la foto):\n  ${errores.join('\n  ')}`);
}

const NUMERIC = /^-?\d+(\.\d+)?$/;
function asNumber(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && NUMERIC.test(v)) return Number(v);
  return null;
}

function diff(a, b, where, out) {
  const na = asNumber(a);
  const nb = asNumber(b);
  if (na !== null && nb !== null) {
    if (Math.abs(na - nb) > 0.005) out.push(`${where}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${where}: ${a.length} elementos -> ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) diff(a[i], b[i], `${where}[${i}]`, out);
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) out.push(`${where}.${k}: (no estaba) -> ${JSON.stringify(b[k]).slice(0, 120)}`);
      else if (!(k in b)) out.push(`${where}.${k}: ${JSON.stringify(a[k]).slice(0, 120)} -> (ya no está)`);
      else diff(a[k], b[k], `${where}.${k}`, out);
    }
    return;
  }
  if (a !== b) out.push(`${where}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
}

function cmdComparar([a, b], flags = {}) {
  if (!a || !b) die('uso: comparar <foto a> <foto b> [--sin=texto] [--todas]');
  const load = (n) => JSON.parse(fs.readFileSync(path.join(OUT, `${n}.json`), 'utf8')).respuestas;
  // --sin=texto deja por fuera las respuestas cuya ruta lo contiene (p. ej.
  // una lista que crece y corre todas las posiciones).
  const skip = flags.sin ? String(flags.sin) : null;
  const pick = (r) => (skip ? Object.fromEntries(Object.entries(r).filter(([k]) => !k.includes(skip))) : r);
  const out = [];
  diff(pick(load(a)), pick(load(b)), '', out);
  if (!out.length) {
    console.log(`[sim] ${a} y ${b} son idénticas (tolerancia 0,005)${skip ? `, sin "${skip}"` : ''}`);
    return;
  }
  const limit = flags.todas ? Infinity : 200;
  console.log(`[sim] ${out.length} diferencias entre ${a} y ${b}${skip ? ` (sin "${skip}")` : ''}:`);
  for (const line of out.slice(0, limit)) console.log(`  ${line}`);
  if (out.length > limit) console.log(`  … y ${out.length - limit} más (--todas para verlas)`);
  process.exitCode = 1;
}

// ─── reservar ────────────────────────────────────────────────────────────

/** Primer hueco libre (en punto, 09–16 h de Bogotá) entre 3 y 40 días adelante. */
const BUFFER_MS = 15 * 60_000;

async function freeSlot(client, { tutorId, studentId, hours }) {
  // Las columnas son `timestamp` sin zona guardado en UTC: node-pg las leería
  // como hora local de esta máquina, así que se piden ya convertidas.
  const { rows } = await client.query(
    `SELECT s.start_timestamp AT TIME ZONE 'UTC' AS start, s.end_timestamp AT TIME ZONE 'UTC' AS "end", s.tutor_id, p.student_id
       FROM sessions s LEFT JOIN session_participants p ON p.session_id = s.id
      WHERE s.status NOT IN ('Canceled', 'Rejected')
        AND s.end_timestamp > now()
        AND (s.tutor_id = $1 OR p.student_id = $2)`,
    [tutorId, studentId],
  );
  const busy = rows.map((r) => ({ start: new Date(r.start), end: new Date(r.end), tutor: r.tutor_id === tutorId }));
  for (let day = 3; day <= 40; day += 1) {
    const ymd = bogotaDay(day);
    const tutorHoursThatDay = busy
      .filter((b) => b.tutor && new Date(b.start.getTime() - BOGOTA_OFFSET_H * 3600e3).toISOString().slice(0, 10) === ymd)
      .reduce((acc, b) => acc + (b.end - b.start) / 3600e3, 0);
    if (tutorHoursThatDay + hours > 5) continue;
    for (let h = 9; h + hours <= 17; h += 1) {
      const start = new Date(`${ymd}T${String(h).padStart(2, '0')}:00:00-05:00`);
      const end = new Date(start.getTime() + hours * 3600e3);
      // Mismo margen que createSessionWithParticipant (15 min antes y después).
      if (!busy.some((b) => b.start < new Date(end.getTime() + BUFFER_MS) && start < new Date(b.end.getTime() + BUFFER_MS))) {
        return { start, end };
      }
    }
  }
  return die('no encontré un hueco libre en los próximos 40 días');
}

async function wompiFetch(urlPath, { method = 'GET', key, body } = {}) {
  const res = await fetch(`${WOMPI_SANDBOX}${urlPath}`, {
    method,
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) die(`Wompi sandbox ${method} ${urlPath}: ${res.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json.data;
}

async function payInSandbox({ intent, card, email }) {
  const pub = intent.public_key;
  if (!String(pub).startsWith('pub_test_')) die('la llave pública que devolvió la página no es de prueba: no pago nada');
  const merchant = await wompiFetch(`/merchants/${pub}`);
  const cardToken = await wompiFetch('/tokens/cards', {
    method: 'POST',
    key: pub,
    body: { number: card, cvc: '123', exp_month: '12', exp_year: '29', card_holder: 'Sim Calico' },
  });
  const tx = await wompiFetch('/transactions', {
    method: 'POST',
    key: pub,
    body: {
      acceptance_token: merchant.presigned_acceptance.acceptance_token,
      accept_personal_auth: merchant.presigned_personal_data_auth?.acceptance_token,
      amount_in_cents: intent.amountInCents,
      currency: 'COP',
      signature: intent.signature,
      customer_email: email,
      reference: intent.reference,
      payment_method: { type: 'CARD', token: cardToken.id, installments: 1 },
    },
  });
  let status = tx.status;
  for (let i = 0; i < 30 && status === 'PENDING'; i += 1) {
    await sleep(2000);
    status = (await wompiFetch(`/transactions/${tx.id}`)).status;
  }
  return { id: tx.id, status };
}

const MONEY_COLUMNS = ['amount', 'original_amount', 'discount_amount', 'group_surcharge', 'tutor_payout_base', 'tutor_payout_amount', 'status', 'tutor_payout_status'];

async function cmdReservar(flags) {
  if (!serverPid()) die('la página de simulación no está corriendo (`sim start`)');
  const hours = Number(flags.horas ?? 1);
  const groupSize = Number(flags.grupo ?? 1);
  const card = flags.tarjeta === 'rechazada' ? '4111111111111111' : '4242424242424242';

  await withDb(async (client) => {
    const { tutors, students } = await loadPeople(client);
    const student = students[Number(flags.estudiante ?? 1) - 1];
    const tutor = tutors[Number(flags.tutor ?? 1) - 1];
    if (!student || !tutor) die('estudiante 1–4 y tutor 1–3');
    const code = flags.materia ?? 'SIMU2001';
    const { rows: [course] } = await client.query('SELECT id, base_price FROM courses WHERE code = $1', [code]);
    if (!course) die(`no existe la materia ${code}`);
    const { start, end } = await freeSlot(client, { tutorId: tutor.id, studentId: student.id, hours });

    console.log(`[sim] ${student.key} reserva con ${tutor.key}: ${code}, ${hours} h, ${start.toISOString()}${flags.cupon ? `, cupón ${flags.cupon}` : ''}${groupSize > 1 ? `, grupo de ${groupSize}` : ''}`);
    const intentRes = await api('POST', '/api/payments/create-intent', {
      token: student.token,
      body: {
        tutorId: tutor.id,
        courseId: course.id,
        startTimestamp: start.toISOString(),
        endTimestamp: end.toISOString(),
        topicsToReview: '[sim] reserva de punta a punta',
        ...(flags.cupon ? { couponCode: flags.cupon } : {}),
        ...(groupSize > 1 ? { groupSize } : {}),
      },
    });
    if (intentRes.status !== 200 || !intentRes.json.success) die(`create-intent: ${intentRes.status} ${JSON.stringify(intentRes.json)}`);

    let paymentWhere;
    if (intentRes.json.free) {
      console.log('[sim] cupón del 100 %: sin Wompi');
      paymentWhere = ['id = $1', intentRes.json.payment.id];
    } else {
      const { intent } = intentRes.json;
      console.log(`[sim] cobro firmado por la página: ${intent.amount} COP (lista ${intent.pricing.originalAmount}, descuento ${intent.pricing.discountAmount}, recargo ${intent.pricing.groupSurcharge})`);
      const tx = await payInSandbox({ intent, card, email: `${student.key}@example.com` });
      console.log(`[sim] Wompi sandbox: transacción ${tx.id} ${tx.status}`);
      const confirm = await api('POST', '/api/payments/confirm-payment', {
        token: student.token,
        body: { reference: intent.reference, transactionData: { id: tx.id } },
      });
      console.log(`[sim] confirm-payment: ${confirm.status} ${confirm.json.success ? 'OK' : JSON.stringify(confirm.json).slice(0, 300)}`);
      if (!confirm.json.success) return;
      paymentWhere = ['wompi_id = $1', tx.id];
    }
    const { rows: [payment] } = await client.query(`SELECT * FROM payments WHERE ${paymentWhere[0]}`, [paymentWhere[1]]);
    if (!payment) die('la página respondió OK pero no hay fila en payments');
    const shown = Object.fromEntries(MONEY_COLUMNS.filter((c) => c in payment).map((c) => [c, payment[c]]));
    if (!('tutor_payout_amount' in payment)) shown.tutor_payout_amount = '(la columna no existe todavía)';
    console.log(`[sim] pago ${payment.id} (tutoría ${payment.session_id}):`);
    console.table(shown);
  });
}

// ─── comprar un paquete ──────────────────────────────────────────────────

async function cmdComprar(flags) {
  if (!serverPid()) die('la página de simulación no está corriendo (`sim start`)');
  const card = flags.tarjeta === 'rechazada' ? '4111111111111111' : '4242424242424242';
  await withDb(async (client) => {
    const { tutors, students } = await loadPeople(client);
    const student = students[Number(flags.estudiante ?? 1) - 1];
    const tutor = tutors[Number(flags.tutor ?? 1) - 1];
    if (!student || !tutor) die('estudiante 1–4 y tutor 1–3');
    const code = flags.materia ?? 'SIMU2001';
    const { rows: [course] } = await client.query('SELECT id FROM courses WHERE code = $1', [code]);
    if (!course) die(`no existe la materia ${code}`);
    const hours = Number(flags.horas ?? 8);

    console.log(`[sim] ${student.key} compra ${hours} h de ${code} con ${tutor.key}`);
    const res = await api('POST', '/api/packages/checkout', {
      token: student.token,
      body: { tutorId: tutor.id, courseId: course.id, hours, acceptTerms: true },
    });
    if (res.status !== 200 || !res.json.success) die(`packages/checkout: ${res.status} ${JSON.stringify(res.json)}`);
    const { checkout } = res.json;
    console.log(`[sim] cobro firmado: ${checkout.purchase.amount} COP (lista ${checkout.purchase.originalAmount}, ${checkout.purchase.discountPercent} %), referencia ${checkout.reference}`);
    const tx = await payInSandbox({ intent: { ...checkout, public_key: checkout.publicKey }, card, email: `${student.key}@example.com` });
    console.log(`[sim] Wompi sandbox: transacción ${tx.id} ${tx.status}`);
    if (flags['sin-confirmar']) return;
    const confirm = await api('POST', '/api/payments/confirm-payment', {
      token: student.token,
      body: { reference: checkout.reference, transactionData: { id: tx.id } },
    });
    console.log(`[sim] confirm-payment: ${confirm.status} ${JSON.stringify(confirm.json).slice(0, 700)}`);
  });
}

// ─── agendar con un paquete ──────────────────────────────────────────────

async function cmdAgendar(flags) {
  if (!serverPid()) die('la página de simulación no está corriendo (`sim start`)');
  const hours = Number(flags.horas ?? 1);
  await withDb(async (client) => {
    const { students } = await loadPeople(client);
    const student = students[Number(flags.estudiante ?? 1) - 1];
    if (!student) die('estudiante 1–4');
    const { rows: [pkg] } = await client.query(
      `SELECT id, tutor_id FROM session_packages
        WHERE student_id = $1 AND paid_at IS NOT NULL AND status = 'ACTIVE' ORDER BY paid_at DESC LIMIT 1`,
      [student.id],
    );
    if (!pkg) die(`${student.key} no tiene paquetes prepagados (usa \`comprar\`)`);
    for (let i = 0; i < Number(flags.veces ?? 1); i += 1) {
      const { start, end } = await freeSlot(client, { tutorId: pkg.tutor_id, studentId: student.id, hours });
      const res = await api('POST', `/api/packages/${pkg.id}/sessions`, {
        token: student.token,
        body: { startTimestamp: start.toISOString(), endTimestamp: end.toISOString(), topicsToReview: '[sim] con el paquete' },
      });
      const { json } = res;
      console.log(`[sim] ${student.key} agenda ${hours} h el ${start.toISOString()} -> ${res.status} ${json.success ? `pago ${json.payment.amount}, quedan ${json.package.remainingMinutes / 60} h` : json.error}`);
      if (!json.success) return;
    }
  });
}

// ─── pagar a un tutor ────────────────────────────────────────────────────

/**
 * Lo que haría el admin en Dinero → Pagos a tutores: marca pagadas, en un solo
 * lote, las tutorías pagables del tutor (pagadas por el estudiante, sin pagar
 * al tutor, terminadas o canceladas en la última hora), con la cuenta de banco por defecto y un comprobante
 * del S3 falso. Luego abre Dinero (que sincroniza los asientos automáticos) y
 * muestra cada asiento TUTOR_PAYOUT junto al monto guardado en el pago.
 */
async function cmdPagar(flags) {
  if (!serverPid()) die('la página de simulación no está corriendo (`sim start`)');
  await withDb(async (client) => {
    const { admins, tutors } = await loadPeople(client);
    const tutor = tutors[Number(flags.tutor ?? 1) - 1];
    if (!tutor) die('tutor 1–3');
    const { rows: payable } = await client.query(
      `SELECT p.id, p.tutor_payout_base AS base, p.tutor_payout_amount AS guardado
         FROM payments p JOIN sessions s ON s.id = p.session_id
        WHERE s.tutor_id = $1 AND p.status = 'paid' AND p.tutor_payout_status = 'pending'
          AND (s.status = 'Completed' OR (s.status = 'Accepted' AND s.end_timestamp < now() AT TIME ZONE 'UTC')
            OR (s.status = 'Canceled' AND s.cancellation_rule = 'Late'))
        ORDER BY s.start_timestamp`,
      [tutor.id],
    );
    if (!payable.length) die(`${tutor.key} no tiene tutorías pagables`);
    const { rows: [settings] } = await client.query('SELECT default_bank_account_id FROM finance_settings LIMIT 1');
    const hex = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const proofS3Key = `finance-proofs/${new Date().toISOString().slice(0, 7)}/${hex}.pdf`;

    console.log(`[sim] pagándole a ${tutor.key} ${payable.length} tutoría(s) en un lote`);
    const res = await api('POST', '/api/admin/payouts/bulk-mark-paid', {
      admins,
      body: {
        paymentIds: payable.map((p) => p.id),
        note: '[sim] pago de punta a punta',
        accountId: settings?.default_bank_account_id ?? undefined,
        proofS3Key,
      },
    });
    if (res.status !== 200 || !res.json.success) die(`bulk-mark-paid: ${res.status} ${JSON.stringify(res.json).slice(0, 300)}`);
    console.log(`[sim] bulk-mark-paid: ${res.json.count} marcada(s)`);

    const summary = await api('GET', '/api/admin/finance/summary', { admins });
    if (summary.status !== 200) die(`finance/summary: ${summary.status}`);

    const { rows: entries } = await client.query(
      `SELECT source_id, amount FROM ledger_entries WHERE type = 'TUTOR_PAYOUT' AND source_id = ANY($1::text[])`,
      [payable.map((p) => p.id)],
    );
    const byPayment = new Map(entries.map((e) => [e.source_id, e.amount]));
    console.table(payable.map((p) => ({
      pago: p.id.slice(0, 8),
      base: p.base,
      guardado: p.guardado ?? '(null: regla vieja)',
      asientoDinero: byPayment.get(p.id) ?? '(sin asiento)',
    })));
    const total = entries.reduce((acc, e) => acc + Number(e.amount), 0);
    console.log(`[sim] total en Dinero (TUTOR_PAYOUT): ${total.toFixed(2)}`);
  });
}

// ─── sql ─────────────────────────────────────────────────────────────────

async function cmdSql([query]) {
  if (!query) die('uso: sql "<consulta>"');
  await withDb(async (client) => {
    let res;
    try {
      res = await client.query(query);
    } catch (err) {
      die(`SQL: ${err.message}`);
    }
    if (res.rows?.length) console.table(res.rows);
    else console.log(`[sim] ${res.command} ${res.rowCount ?? ''}`);
  });
}

// ─── api ─────────────────────────────────────────────────────────────────

async function cmdApi([method, urlPath], flags) {
  if (!method || !urlPath?.startsWith('/')) {
    die("uso: api <METODO> </ruta> [--como=sim-tutor1|anonimo] [--cuerpo='{...}']");
  }
  const como = typeof flags.como === 'string' ? flags.como : 'anonimo';
  let token;
  if (como !== 'anonimo') {
    const people = await withDb(loadPeople);
    const person = [...people.admins, ...people.tutors, ...people.students].find((p) => p.key === como);
    if (!person) die(`no existe "${como}" (usa la parte antes de la @, p. ej. sim-tutor1, o anonimo)`);
    token = person.token;
  }
  let body;
  if (typeof flags.cuerpo === 'string') {
    try {
      body = JSON.parse(flags.cuerpo);
    } catch {
      die('--cuerpo no es JSON válido');
    }
  }
  const res = await api(method.toUpperCase(), urlPath, { token, body });
  console.log(`[sim] ${method.toUpperCase()} ${urlPath} como ${como} -> ${res.status}`);
  console.log(JSON.stringify(res.json, null, 2));
}

// ─── main ────────────────────────────────────────────────────────────────

const [command, ...args] = process.argv.slice(2);
const { flags, rest } = parseFlags(args);
const commands = {
  db: () => cmdDb(flags),
  migrar: () => cmdMigrar(rest),
  build: () => cmdBuild(),
  start: () => cmdStart(),
  parar: () => cmdParar(),
  reiniciar: async () => { await cmdParar(); await cmdStart(); },
  foto: () => cmdFoto(rest),
  comparar: () => cmdComparar(rest, flags),
  reservar: () => cmdReservar(flags),
  comprar: () => cmdComprar(flags),
  agendar: () => cmdAgendar(flags),
  pagar: () => cmdPagar(flags),
  sql: () => cmdSql(rest),
  api: () => cmdApi(rest, flags),
};
if (!commands[command]) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
  process.exit(command ? 1 : 0);
}
await commands[command]();
