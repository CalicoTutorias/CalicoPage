/**
 * Semilla de la base de simulación (calico_sim). La corre `node scripts/sim/sim.mjs db`.
 *
 * Deja datos "históricos": pagos como los que escribió el código de 2026-2,
 * uno por cada caso de plata que muestran Dinero, Métricas, Pagos a tutores y
 * las estadísticas del tutor. Las reservas nuevas se hacen de punta a punta
 * con `sim.mjs reservar`, por el mismo camino que usa el navegador.
 *
 * Todas las cuentas usan la contraseña SIM_PASSWORD; los correos terminan en
 * @sim.local, así que ningún correo real puede salir de aquí.
 */

const { Pool } = require('pg');
const bcrypt = require('bcrypt');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../../src/generated/prisma');

const SIM_PASSWORD = 'SimClave123!';
// Lo que el código de 2026-2 le daba al tutor. Fijo a propósito: estos pagos
// son historia y no cambian aunque cambie la comisión.
const LEGACY_TUTOR_SHARE = 0.85;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function assertSimDatabase(raw) {
  const url = new URL(raw);
  const ok = ['localhost', '127.0.0.1'].includes(url.hostname)
    && url.port === '5433'
    && url.pathname === '/calico_sim';
  if (!ok) throw new Error(`La semilla solo corre contra calico_sim local (recibió ${url.hostname}:${url.port}${url.pathname}).`);
  return url;
}

function createClient() {
  const url = assertSimDatabase(process.env.DATABASE_URL);
  const pool = new Pool({
    host: url.hostname,
    port: Number(url.port),
    database: url.pathname.slice(1),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ssl: false,
  });
  return new PrismaClient({ adapter: new PrismaPg(pool) });
}

const prisma = createClient();

/** 10:00 de Bogotá (15:00 UTC), `days` días atrás (negativo = en el futuro). */
function daysAgo(days, hour = 15) {
  const d = new Date(Date.now() - days * DAY_MS);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
}

// El campo existe desde la fase 0 (payments.tutor_payout_amount). Si el
// cliente ya lo conoce, los pagos históricos lo traen lleno como lo deja el
// llenado de la migración; si no, se crean como antes de la fase 0.
const HAS_PAYOUT_AMOUNT = Boolean(prisma.payment.fields && prisma.payment.fields.tutorPayoutAmount);

function legacyPayoutAmount(base) {
  return Math.round(Number(base) * LEGACY_TUTOR_SHARE * 100) / 100;
}

async function createUser({ key, name, role = 'STUDENT', tutor = false, passwordHash }) {
  return prisma.user.create({
    data: {
      email: `${key}@sim.local`,
      name,
      role,
      passwordHash,
      isEmailVerified: true,
      isTutorApproved: tutor,
      isTutorRequested: tutor,
      terms: true,
      // Sin foto un tutor no sale en la búsqueda (plan F9.3). La URL nunca se
      // descarga desde el servidor; el navegador de la sim no la necesita.
      ...(tutor ? { profilePictureUrl: `https://calico-sim.s3.us-east-1.amazonaws.com/profile-pictures/sim/${key}.webp` } : {}),
      ...(tutor ? { tutorProfile: { create: { schoolEmail: `${key}@uniandes.sim.local` } } } : {}),
    },
  });
}

/**
 * Una tutoría con su pago, escrita como la dejaba el código de 2026-2.
 * `money`: { amount, originalAmount, discountAmount, tutorPayoutBase, groupSurcharge }
 */
async function historicalSession({
  tutor, student, course, startedDaysAgo, hours = 1, status = 'Completed', source = 'Platform',
  money, payment = {}, label,
}) {
  const start = daysAgo(startedDaysAgo);
  const session = await prisma.session.create({
    data: {
      courseId: course.id,
      tutorId: tutor.id,
      sessionType: 'Individual',
      startTimestamp: start,
      endTimestamp: new Date(start.getTime() + hours * HOUR_MS),
      status,
      source,
      locationType: 'Virtual',
      notes: `[sim] ${label}`,
      createdAt: new Date(start.getTime() - 3 * DAY_MS),
      participants: { create: { studentId: student.id } },
    },
  });
  const base = money.tutorPayoutBase ?? money.amount;
  const row = await prisma.payment.create({
    data: {
      sessionId: session.id,
      studentId: student.id,
      tutorId: tutor.id,
      amount: money.amount,
      originalAmount: money.originalAmount ?? money.amount,
      discountAmount: money.discountAmount ?? 0,
      tutorPayoutBase: base,
      groupSurcharge: money.groupSurcharge ?? 0,
      ...(HAS_PAYOUT_AMOUNT ? { tutorPayoutAmount: legacyPayoutAmount(base) } : {}),
      createdAt: new Date(start.getTime() - 3 * DAY_MS),
      status: 'paid',
      ...payment,
    },
  });
  return { session, payment: row };
}

async function main() {
  const passwordHash = await bcrypt.hash(SIM_PASSWORD, 10);

  // ── Personas ─────────────────────────────────────────────────────────
  for (let i = 1; i <= 4; i += 1) {
    await createUser({ key: `sim-admin${i}`, name: `Admin Sim ${i}`, role: 'ADMIN', passwordHash });
  }
  const tutors = [];
  for (const [key, name] of [['sim-tutor1', 'Ana Tutora Sim'], ['sim-tutor2', 'Beto Tutor Sim'], ['sim-tutor3', 'Caro Tutora Sim']]) {
    tutors.push(await createUser({ key, name, tutor: true, passwordHash }));
  }
  const students = [];
  for (let i = 1; i <= 4; i += 1) {
    students.push(await createUser({ key: `sim-est${i}`, name: `Estudiante Sim ${i}`, passwordHash }));
  }
  const [t1, t2, t3] = tutors;
  const [e1, e2, e3, e4] = students;

  // Horario: todos los días de 08:00 a 18:00 en Bogotá, como la suite de integración.
  for (const tutor of tutors) {
    await prisma.schedule.create({ data: { userId: tutor.id, timezone: 'America/Bogota' } });
    await prisma.availability.createMany({
      data: Array.from({ length: 7 }, (_, dayOfWeek) => ({
        userId: tutor.id,
        dayOfWeek,
        startTime: new Date('1970-01-01T08:00:00.000Z'),
        endTime: new Date('1970-01-01T18:00:00.000Z'),
      })),
    });
  }

  // ── Materias de los 3 niveles (y dos precios de hoy que no calzan) ──
  const career = await prisma.career.create({ data: { code: 'SIMU', name: 'Simulación' } });
  const courseRows = [
    ['SIMU1001', 'Introducción Sim', 'Introductory', 35000],
    ['SIMU2001', 'Estructuras Sim', 'Foundational', 45000],
    ['SIMU3001', 'Algoritmos Sim', 'Challenging', 55000],
    ['SIMU2002', 'Cálculo Sim', 'Foundational', 40000],
    ['SIMU2003', 'Física Sim', 'Foundational', 50000],
  ];
  const courses = {};
  for (const [code, name, complexity, basePrice] of courseRows) {
    courses[code] = await prisma.course.create({
      data: { code, name, complexity, basePrice, careerId: career.id },
    });
  }
  const offers = [
    [t1, ['SIMU1001', 'SIMU2001', 'SIMU3001']],
    [t2, ['SIMU2001', 'SIMU2002', 'SIMU2003']],
    [t3, ['SIMU3001', 'SIMU2003', 'SIMU1001']],
  ];
  for (const [tutor, codes] of offers) {
    await prisma.tutorCourse.createMany({
      data: codes.map((code) => ({ tutorId: tutor.id, courseId: courses[code].id, status: 'Approved' })),
    });
  }

  // ── Cupones ──────────────────────────────────────────────────────────
  const calico10 = await prisma.coupon.create({
    data: { code: 'SIMCALICO10', discountType: 'PERCENT', discountValue: 10, absorber: 'CALICO', perUserLimit: 10 },
  });
  const shared20 = await prisma.coupon.create({
    data: { code: 'SIMSHARED20', discountType: 'PERCENT', discountValue: 20, absorber: 'SHARED', perUserLimit: 10 },
  });
  const gratis = await prisma.coupon.create({
    data: { code: 'SIMGRATIS', discountType: 'PERCENT', discountValue: 100, absorber: 'CALICO', perUserLimit: 10 },
  });

  // ── Dinero: cuentas, fecha de corte, un saldo inicial y un gasto ──────
  const wompiAccount = await prisma.financeAccount.create({ data: { name: 'Wompi Sim', type: 'WOMPI' } });
  const bank = await prisma.financeAccount.create({ data: { name: 'Bancolombia Sim', type: 'BANK', gmfApplies: true } });
  const cash = await prisma.financeAccount.create({ data: { name: 'Efectivo Sim', type: 'CASH' } });
  const cutoff = daysAgo(150, 5);
  await prisma.financeSettings.create({
    data: {
      id: 1,
      cutoffDate: cutoff,
      wompiAccountId: wompiAccount.id,
      defaultBankAccountId: bank.id,
      defaultManualAccountId: cash.id,
    },
  });
  const infra = await prisma.expenseCategory.create({ data: { name: 'Infraestructura Sim' } });
  await prisma.ledgerEntry.create({
    data: { type: 'OPENING_BALANCE', direction: 'IN', amount: 500000, accountId: bank.id, effectiveAt: cutoff, description: '[sim] saldo inicial' },
  });
  await prisma.ledgerEntry.create({
    data: {
      type: 'EXPENSE', direction: 'OUT', amount: 127000, accountId: bank.id, effectiveAt: daysAgo(30),
      categoryId: infra.id, description: '[sim] Vercel + RDS',
    },
  });

  // ── Pagos históricos: un caso de plata por fila ──────────────────────
  const paidOut = (days, account = bank) => ({
    tutorPayoutStatus: 'paid', tutorPayoutAt: daysAgo(days), tutorPayoutAccountId: account.id,
    tutorPayoutNote: '[sim] transferencia',
  });
  const wompi = (n) => ({ wompiId: `sim-hist-${n}` });

  // H1 pago normal, ya pagado al tutor
  await historicalSession({ label: 'H1 normal pagado al tutor', tutor: t1, student: e1, course: courses.SIMU2001, startedDaysAgo: 120,
    money: { amount: 45000 }, payment: { ...wompi(1), ...paidOut(110) } });
  // H2 dos horas, pagado al tutor
  await historicalSession({ label: 'H2 dos horas pagado', tutor: t1, student: e2, course: courses.SIMU3001, startedDaysAgo: 75, hours: 2,
    money: { amount: 110000 }, payment: { ...wompi(2), ...paidOut(70) } });
  // H3 y H4 pendientes de pagar al tutor
  await historicalSession({ label: 'H3 pendiente al tutor', tutor: t2, student: e1, course: courses.SIMU2002, startedDaysAgo: 40,
    money: { amount: 40000 }, payment: wompi(3) });
  await historicalSession({ label: 'H4 hora y media pendiente', tutor: t2, student: e3, course: courses.SIMU2003, startedDaysAgo: 20, hours: 1.5,
    money: { amount: 75000 }, payment: wompi(4) });

  // H5 cupón que asume Calico: el tutor cobra sobre el precio de lista
  const h5 = await historicalSession({ label: 'H5 cupón Calico 10 %', tutor: t3, student: e2, course: courses.SIMU3001, startedDaysAgo: 15,
    money: { amount: 49500, originalAmount: 55000, discountAmount: 5500, tutorPayoutBase: 55000 },
    payment: { ...wompi(5), couponId: calico10.id } });
  await prisma.couponRedemption.create({ data: {
    couponId: calico10.id, userId: e2.id, intentReference: 'sim-ref-h5', status: 'APPROVED', approvedAt: daysAgo(18),
    paymentId: h5.payment.id, sessionId: h5.session.id,
    originalAmount: 55000, discountAmount: 5500, finalAmount: 49500, tutorPayoutBase: 55000, absorber: 'CALICO',
  } });

  // H6 cupón compartido: el tutor cobra sobre lo pagado
  const h6 = await historicalSession({ label: 'H6 cupón compartido 20 %', tutor: t3, student: e4, course: courses.SIMU1001, startedDaysAgo: 10,
    money: { amount: 28000, originalAmount: 35000, discountAmount: 7000, tutorPayoutBase: 28000 },
    payment: { ...wompi(6), couponId: shared20.id } });
  await prisma.couponRedemption.create({ data: {
    couponId: shared20.id, userId: e4.id, intentReference: 'sim-ref-h6', status: 'APPROVED', approvedAt: daysAgo(13),
    paymentId: h6.payment.id, sessionId: h6.session.id,
    originalAmount: 35000, discountAmount: 7000, finalAmount: 28000, tutorPayoutBase: 28000, absorber: 'SHARED',
  } });

  // H7 cortesía 100 %: no pasa por Wompi, Calico le paga al tutor
  const h7 = await historicalSession({ label: 'H7 cortesía 100 %', tutor: t1, student: e3, course: courses.SIMU1001, startedDaysAgo: 8,
    money: { amount: 0, originalAmount: 35000, discountAmount: 35000, tutorPayoutBase: 35000 },
    payment: { couponId: gratis.id } });
  await prisma.couponRedemption.create({ data: {
    couponId: gratis.id, userId: e3.id, intentReference: 'sim-ref-h7', status: 'APPROVED', approvedAt: daysAgo(11),
    paymentId: h7.payment.id, sessionId: h7.session.id,
    originalAmount: 35000, discountAmount: 35000, finalAmount: 0, tutorPayoutBase: 35000, absorber: 'CALICO',
  } });

  // H8 y H9 paquete manual de 6 h (15 %, mitad tutor y mitad Calico)
  const pkg = await prisma.sessionPackage.create({ data: {
    studentId: e4.id, tutorId: t2.id, courseId: courses.SIMU2001.id, committedMinutes: 360,
    discountPercent: 15, tutorSharePercent: 50, notes: '[sim] paquete',
  } });
  // 1 h 30 a 45.000/h = 67.500; descuento 10.125; el tutor pone 5.063
  await historicalSession({ label: 'H8 paquete manual pagado', tutor: t2, student: e4, course: courses.SIMU2001, startedDaysAgo: 30, hours: 1.5,
    source: 'ManualAdmin',
    money: { amount: 57375, originalAmount: 67500, discountAmount: 10125, tutorPayoutBase: 62437 },
    payment: { packageId: pkg.id, proofS3Key: 'sim/comprobante-h8.png', proofUploadedAt: daysAgo(29), ...paidOut(25, cash) } });
  await historicalSession({ label: 'H9 paquete manual sin comprobante', tutor: t2, student: e4, course: courses.SIMU2001, startedDaysAgo: 5, hours: 1.5,
    source: 'ManualAdmin',
    money: { amount: 57375, originalAmount: 67500, discountAmount: 10125, tutorPayoutBase: 62437 },
    payment: { packageId: pkg.id, status: 'pending' } });

  // H10 cancelada y devuelta; H11 cancelada con devolución pendiente
  await historicalSession({ label: 'H10 cancelada devuelta', tutor: t3, student: e1, course: courses.SIMU3001, startedDaysAgo: 12, status: 'Canceled',
    money: { amount: 55000 },
    payment: { ...wompi(10), refundStatus: 'Refunded', refundAmount: 55000, refundedAt: daysAgo(11), refundAccountId: bank.id, refundReason: '[sim] canceló el tutor' } });
  await historicalSession({ label: 'H11 cancelada devolución pendiente', tutor: t1, student: e4, course: courses.SIMU2001, startedDaysAgo: 6, status: 'Canceled',
    money: { amount: 45000 },
    payment: { ...wompi(11), refundStatus: 'Pending', refundReason: '[sim] canceló el estudiante' } });

  // H12 tutoría futura ya pagada
  await historicalSession({ label: 'H12 futura pagada', tutor: t1, student: e2, course: courses.SIMU3001, startedDaysAgo: -5, status: 'Accepted',
    money: { amount: 55000 }, payment: wompi(12) });

  // H13 pago fallido (no cuenta en nada)
  await historicalSession({ label: 'H13 pago fallido', tutor: t3, student: e3, course: courses.SIMU2003, startedDaysAgo: 3, status: 'Rejected',
    money: { amount: 50000 }, payment: { ...wompi(13), status: 'failed' } });

  // H14 anterior al corte de Dinero, pagado al tutor
  await historicalSession({ label: 'H14 antes del corte de Dinero', tutor: t2, student: e2, course: courses.SIMU2002, startedDaysAgo: 200,
    money: { amount: 40000 }, payment: { ...wompi(14), ...paidOut(195) } });

  // Contadores del perfil del tutor (next_payment / total_earning), como los
  // dejaba el código: suman la base de lo pagado por el estudiante.
  for (const tutor of tutors) {
    const rows = await prisma.payment.findMany({
      where: { tutorId: tutor.id, status: 'paid', refundStatus: 'None' },
      select: { tutorPayoutBase: true, tutorPayoutStatus: true },
    });
    const sum = (status) => rows.filter((r) => r.tutorPayoutStatus === status).reduce((acc, r) => acc + Number(r.tutorPayoutBase), 0);
    await prisma.tutorProfile.update({ where: { userId: tutor.id }, data: { nextPayment: sum('pending'), totalEarning: sum('paid') } });
  }

  const counts = {
    usuarios: await prisma.user.count(),
    materias: await prisma.course.count(),
    tutorias: await prisma.session.count(),
    pagos: await prisma.payment.count(),
    conMontoDelTutor: HAS_PAYOUT_AMOUNT,
  };
  console.log('[sim] semilla lista:', JSON.stringify(counts));
}

main()
  .catch((err) => {
    console.error('[sim] la semilla falló:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
