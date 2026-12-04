#!/usr/bin/env node
/**
 * Reparte el código del monolito en los tres repos nuevos (API, front y admin).
 *
 *   node scripts/split/sync.mjs <back|front|admin> <carpeta-del-repo> [--check]
 *
 * Mientras dure la migración el monolito sigue siendo la fuente: se desarrolla
 * aquí y este script vuelve a copiar. Es repetible — cada corrida deja en el
 * destino exactamente lo que ese repo necesita hoy y borra lo que ya no.
 *
 * Qué copia a cada repo:
 *   1. El cierre de imports desde sus puntos de entrada (rutas de API, páginas
 *      del front o páginas del admin). Lo que nadie importa no viaja.
 *   2. Carpetas enteras que no se descubren por imports (prisma, public, docs…).
 *   3. Los tests cuyas dependencias existen completas en ese repo. Cada test va
 *      a un solo repo: API primero, luego front, luego admin.
 *
 * Qué NO toca: los archivos propios del repo (package.json, next.config.mjs,
 * README, layout raíz del admin…). El script recuerda qué copió en
 * `.monolith-sync.json`; un archivo del destino que no está en esa lista es del
 * repo y gana siempre, aunque el monolito tenga uno con la misma ruta.
 *
 * `--check` no escribe: sale con código 1 si el destino está desactualizado.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'src');
const GENERATED = path.join(SRC, 'generated');
const MANIFEST = '.monolith-sync.json';

// ── Qué va a cada repo ───────────────────────────────────────────────────────

const ROUTE_FILE = /\/(page|layout|loading|error|global-error|not-found|template|default|route)\.(js|jsx|ts|tsx)$/;
const under = (rel, dir) => rel === dir || rel.startsWith(`${dir}/`);

const TARGETS = {
  back: {
    // Todas las rutas de API y el arranque de Sentry en el servidor.
    isEntry: (rel) =>
      under(rel, 'src/app/api') ||
      ['src/instrumentation.ts', 'src/sentry.server.config.ts', 'src/sentry.edge.config.ts'].includes(rel),
    copy: [
      'src/shared',
      'src/__integration__',
      'prisma',
      'prisma.config.ts',
      'infra',
      'docs',
      'docker-compose.yml',
      'jest.integration.config.mjs',
    ],
    skip: (rel) =>
      // Respaldos sueltos del esquema: no son parte del proyecto.
      /^prisma\/.*\.(bak|backup\.\d+(\.json)?)$/.test(rel) ||
      /^prisma\/schema\.prisma\.backup\./.test(rel) ||
      under(rel, 'docs/superpowers') ||
      under(rel, 'docs/marketing'),
  },
  front: {
    // Todas las páginas menos la API y el admin, más el arranque del navegador.
    isEntry: (rel) =>
      (under(rel, 'src/app') &&
        !under(rel, 'src/app/api') &&
        !under(rel, 'src/app/home/admin') &&
        ROUTE_FILE.test(rel)) ||
      // `src/middleware.js` no viaja: el front trae su propio `src/proxy.js`
      // (modo mantenimiento + reenvío de la IP del visitante a la API).
      rel === 'src/instrumentation-client.ts',
    copy: [
      'src/shared',
      'src/setupTests.js',
      'src/app/styles/design-tokens.css',
      'public',
      'docs/SEPARACION.md',
      'docs/PATTERNS.md',
      'docs/PROJECT.md',
      'docs/specs/functional.md',
      'docs/marketing',
    ],
    skip: () => false,
  },
  admin: {
    // El panel y el arranque del navegador. El layout, la página raíz, el
    // login y la sesión son propios del repo admin.
    isEntry: (rel) =>
      (under(rel, 'src/app/home/admin') && !/__tests__/.test(rel)) ||
      [
        'src/app/not-found.jsx',
        'src/app/globals.css',
        'src/instrumentation-client.ts',
        // Los usan los archivos propios del repo admin, que el script no ve.
        'src/app/context/AuthWrapper.js',
        'src/app/components/LocaleSwitcher.jsx',
        'src/app/components/GoogleSignInButton/GoogleSignInButton.jsx',
        'src/app/services/authFetch.js',
      ].includes(rel),
    // Rutas que también existen en el monolito pero que en el panel son otra
    // cosa: su propio login (solo cuentas ADMIN) y su propia sesión. No se
    // copian ni se recorren sus imports: lo que solo usaba la versión del
    // monolito (registro, recuperar contraseña…) no viaja al panel.
    owned: [
      'src/app/context/SecureAuthContext.js',
      'src/app/auth/login/page.jsx',
      // El guard del panel: aquí no existe "con sesión pero sin ser admin".
      'src/app/home/admin/layout.jsx',
    ],
    copy: [
      'src/shared',
      'src/setupTests.js',
      'src/app/styles/design-tokens.css',
      'docs/SEPARACION.md',
      'docs/PATTERNS.md',
      'public/CalicoLogo.png',
      'public/CalicoLogoSimple.png',
      'public/happy-calico.png',
    ],
    skip: () => false,
  },
};

/** Orden en que se reparten los tests: el primero que pueda correrlo se lo queda. */
const TEST_PRIORITY = ['back', 'front', 'admin'];

// ── Lectura del árbol y de los imports ───────────────────────────────────────

const IGNORED_DIRS = new Set(['node_modules', '.next', '.git', 'generated', 'coverage', 'test-results', 'playwright-report']);
const CODE = /\.(js|jsx|ts|tsx|mjs)$/;
const CSS = /\.css$/;
const RESOLVE_EXTS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.json', '.css'];

const isTestFile = (rel) =>
  /(^|\/)__tests__\//.test(rel) || /\.(test|spec)\.[jt]sx?$/.test(rel);

function walk(abs, out = []) {
  if (!fs.existsSync(abs)) return out;
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    out.push(abs);
    return out;
  }
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walk(path.join(abs, entry.name), out);
    } else {
      out.push(path.join(abs, entry.name));
    }
  }
  return out;
}

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

function resolveSpecifier(fromAbs, spec) {
  let base;
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromAbs), spec);
  else return null; // paquete de npm
  const candidates = [
    base,
    ...RESOLVE_EXTS.map((ext) => base + ext),
    ...RESOLVE_EXTS.map((ext) => path.join(base, `index${ext}`)),
  ];
  // El cliente de Prisma se genera en cada repo (`prisma generate`): no se copia.
  if (base === GENERATED || base.startsWith(GENERATED + path.sep)) return null;
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return undefined; // local pero no existe
}

// import/export … from, import '…', require(), import() y los jest.mock(): un
// test que simula un módulo también necesita que ese módulo exista en el repo.
const JS_SPEC =
  /(?:\bimport\s*(?:[^'"()]*?\s+from\s*)?|\bexport\s+[^'"()]*?\s+from\s*|\brequire\(\s*|\bimport\(\s*|\bjest\.(?:mock|doMock|unmock|dontMock|requireActual|requireMock)\(\s*)(['"])([^'"\n]+)\1/g;
const CSS_SPEC = /@import\s+(?:url\(\s*)?(['"])([^'"\n]+)\1/g;

const allSrc = walk(SRC);
const graph = new Map();
const missing = [];

for (const abs of allSrc) {
  const isCode = CODE.test(abs);
  if (!isCode && !CSS.test(abs)) continue;
  const text = fs.readFileSync(abs, 'utf8');
  const deps = new Set();
  const pattern = isCode ? JS_SPEC : CSS_SPEC;
  pattern.lastIndex = 0;
  let match;
  while ((match = pattern.exec(text))) {
    const spec = match[2];
    const resolved = resolveSpecifier(abs, spec);
    if (resolved === null) continue;
    if (resolved === undefined) missing.push(`${rel(abs)} → ${spec}`);
    else deps.add(resolved);
  }
  graph.set(abs, deps);
}

/** Cierre de imports. Lo que está en `stop` se cuenta, pero no se entra en sus imports. */
function closure(entries, stop = new Set()) {
  const seen = new Set();
  const stack = [...entries];
  while (stack.length) {
    const abs = stack.pop();
    if (seen.has(abs)) continue;
    seen.add(abs);
    if (stop.has(abs)) continue;
    for (const dep of graph.get(abs) ?? []) stack.push(dep);
  }
  return seen;
}

/** Rutas del monolito que un repo declara propias (`owned`): ahí manda el repo. */
const ownedBy = (name) => new Set(TARGETS[name].owned ?? []);
const ownedAbs = (name) => new Set([...ownedBy(name)].map((file) => path.join(ROOT, file)));

// ── Conjunto de archivos de cada repo ────────────────────────────────────────

function productionFiles(name) {
  const target = TARGETS[name];
  const entries = allSrc.filter((abs) => !isTestFile(rel(abs)) && target.isEntry(rel(abs)));
  const owned = ownedBy(name);
  const files = new Set([...closure(entries, ownedAbs(name))].map(rel));
  for (const item of target.copy) {
    for (const abs of walk(path.join(ROOT, item))) files.add(rel(abs));
  }
  for (const file of [...files]) {
    if (target.skip(file) || owned.has(file) || !versionable.has(file)) files.delete(file);
  }
  return files;
}

// Lo que git ignora en el monolito (.env, credenciales, volcados) nunca viaja,
// aunque esté dentro de una carpeta que se copia entera.
const versionable = new Set(
  execSync('git ls-files --cached --others --exclude-standard', { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n')
    .filter(Boolean),
);

const production = Object.fromEntries(Object.keys(TARGETS).map((name) => [name, productionFiles(name)]));

// La suite de integración (Postgres real) es de la API. Un test de ahí que
// también importa código del front es un test de contrato entre los dos lados:
// no puede correr en un solo repo, así que se queda en el monolito.
const contractTests = [];
for (const file of [...production.back]) {
  if (!under(file, 'src/__integration__') || !/\.test\.[jt]sx?$/.test(file)) continue;
  const outside = [...closure([path.join(ROOT, file)])]
    .map(rel)
    .filter((dep) => !under(dep, 'src/__integration__') && !production.back.has(dep));
  if (outside.length) {
    production.back.delete(file);
    contractTests.push(file);
  }
}

/** Tests (y sus ayudantes) repartidos: cada uno al primer repo que tiene todo lo que importa. */
function assignTests() {
  const assigned = Object.fromEntries(Object.keys(TARGETS).map((name) => [name, new Set()]));
  const orphans = [];
  const tests = allSrc.filter((abs) => /\.(test|spec)\.[jt]sx?$/.test(abs) && !under(rel(abs), 'src/__integration__'));
  for (const test of tests) {
    // Un test del monolito que prueba un archivo que el repo declara propio no
    // viaja: prueba la versión del monolito. Uno que solo lo simula, sí.
    let deps;
    const owner = TEST_PRIORITY.find((name) => {
      const owned = ownedBy(name);
      deps = [...closure([test], ownedAbs(name))].map(rel);
      const sources = deps.filter((file) => !isTestFile(file));
      return sources.every((file) => production[name].has(file) || owned.has(file));
    });
    if (!owner) {
      orphans.push({ test: rel(test) });
      continue;
    }
    for (const file of deps) if (isTestFile(file)) assigned[owner].add(file);
  }
  return { assigned, orphans };
}

// ── Sincronización ───────────────────────────────────────────────────────────

function sync(name, dest, { check }) {
  const { assigned, orphans } = assignTests();
  const wanted = new Set([...production[name], ...assigned[name]]);

  const manifestPath = path.join(dest, MANIFEST);
  const previous = fs.existsSync(manifestPath)
    ? new Set(JSON.parse(fs.readFileSync(manifestPath, 'utf8')).files)
    : new Set();

  const copied = [];
  const kept = []; // del repo: misma ruta que en el monolito, pero no la copiamos nosotros
  const changed = [];
  for (const file of [...wanted].sort()) {
    const from = path.join(ROOT, file);
    const to = path.join(dest, file);
    if (fs.existsSync(to) && !previous.has(file)) {
      kept.push(file);
      continue;
    }
    copied.push(file);
    const same = fs.existsSync(to) && fs.readFileSync(from).equals(fs.readFileSync(to));
    if (same) continue;
    changed.push(file);
    if (check) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }

  const copiedSet = new Set(copied);
  const owned = ownedBy(name);
  const removed = [...previous].filter(
    (file) => !copiedSet.has(file) && !owned.has(file) && fs.existsSync(path.join(dest, file)),
  );
  if (!check) {
    for (const file of removed) {
      fs.rmSync(path.join(dest, file));
      let dir = path.dirname(path.join(dest, file));
      while (dir !== dest && fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
        fs.rmdirSync(dir);
        dir = path.dirname(dir);
      }
    }
    let commit = 'desconocido';
    try {
      commit = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
      if (execSync('git status --porcelain', { cwd: ROOT, encoding: 'utf8' }).trim()) commit += '+cambios-sin-commit';
    } catch {
      // sin git: se deja el marcador
    }
    const manifest = {
      aviso: 'Generado por scripts/split/sync.mjs del monolito. Los archivos de esta lista se sobrescriben en cada sincronización: no los edites aquí.',
      target: name,
      monolithCommit: commit,
      files: copied,
    };
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  const tests = [...assigned[name]].filter((file) => /\.(test|spec)\.[jt]sx?$/.test(file)).length;
  console.log(`[${name}] ${copied.length} archivos del monolito (${tests} tests) → ${dest}`);
  console.log(`[${name}] ${changed.length} ${check ? 'desactualizados' : 'escritos'}, ${removed.length} ${check ? 'sobrantes' : 'borrados'}, ${kept.length} propios del repo respetados`);
  if (kept.length) console.log(`[${name}] propios del repo que pisan una ruta del monolito:\n  ${kept.join('\n  ')}`);
  const missingOwned = [...owned].filter((file) => !fs.existsSync(path.join(dest, file)));
  if (missingOwned.length) {
    console.log(`[${name}] FALTAN archivos que el repo declara propios (créalos en el repo):\n  ${missingOwned.join('\n  ')}`);
    process.exitCode = 1;
  }
  if (orphans.length) {
    // Casi siempre son tests de código que ya ninguna página importa.
    console.log(`[${name}] tests que no viajan a ningún repo (su código no lo usa nadie o mezcla front y servidor): ${orphans.length}`);
    for (const orphan of orphans) console.log(`  ${orphan.test}`);
  }
  if (name === 'back' && contractTests.length) {
    console.log(`[${name}] tests de contrato front↔API que se quedan en el monolito: ${contractTests.length}`);
    for (const file of contractTests) console.log(`  ${file}`);
  }
  const broken = [...new Set(missing)].filter((line) => wanted.has(line.split(' → ')[0]));
  if (broken.length) console.log(`[${name}] imports locales que no resuelven:\n  ${broken.join('\n  ')}`);
  return changed.length + removed.length;
}

// ── CLI ──────────────────────────────────────────────────────────────────────

const [name, destArg, ...flags] = process.argv.slice(2);
if (!TARGETS[name] || !destArg) {
  console.error('Uso: node scripts/split/sync.mjs <back|front|admin> <carpeta-del-repo> [--check]');
  process.exit(2);
}
const dest = path.resolve(destArg);
if (!fs.existsSync(dest) || !fs.statSync(dest).isDirectory()) {
  console.error(`No existe la carpeta de destino: ${dest}`);
  process.exit(2);
}
if (dest === ROOT || dest.startsWith(ROOT + path.sep)) {
  console.error('El destino no puede ser el monolito ni estar dentro de él.');
  process.exit(2);
}
const check = flags.includes('--check');
const pending = sync(name, dest, { check });
if (check && pending > 0) process.exit(1);
