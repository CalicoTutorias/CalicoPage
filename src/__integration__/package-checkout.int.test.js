/**
 * Buying a prepaid hours package (plan F5-B, B3) end to end on a real
 * Postgres: one charge = one package, on the price frozen at checkout,
 * whichever path confirms it. Only Wompi's REST lookups and Vercel's waitUntil
 * are replaced.
 */
import { createHash, randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import * as wompiApi from '@/lib/services/wompi-api.service';
import { upsertSchedule } from '@/lib/repositories/availability.repository';
import { closePackage, listPackages, resolveForBooking } from '@/lib/services/session-package.service';
import { reconcileTransaction } from '@/lib/services/payment-reconcile.service';
import { sweepUnconsumedIntents } from '@/lib/services/payment-sweeper.service';
import { prepaidExpiresAt } from '@/shared/payments/prepaid-package';
import { POST as checkoutRoute } from '@/app/api/packages/checkout/route';
import { POST as webhookRoute } from '@/app/api/payments/webhook/route';
import { POST as confirmRoute } from '@/app/api/payments/confirm-payment/route';
import { authHeaders, createCourse, createTutor, createUser, offerCourse, storedIntent } from './helpers/factory';

jest.mock('@vercel/functions', () => {
  const pending = [];
  return { ...jest.requireActual('@vercel/functions'), waitUntil: (p) => void pending.push(p), __pending: pending };
});
jest.mock('@/lib/services/wompi-api.service', () => ({
  ...jest.requireActual('@/lib/services/wompi-api.service'),
  fetchTransaction: jest.fn(),
  findTransactionsByReference: jest.fn(),
}));

const EVENTS_SECRET = 'int-package-events-secret';
const saved = { flag: process.env.NEXT_PUBLIC_PREPAID_PACKAGES, events: process.env.WOMPI_EVENTS_SECRET };
const ledger = new Map();
const tutors = [];
const references = [];

beforeEach(() => {
  process.env.NEXT_PUBLIC_PREPAID_PACKAGES = 'true';
  process.env.WOMPI_EVENTS_SECRET = EVENTS_SECRET;
  ledger.clear();
  wompiApi.fetchTransaction.mockImplementation(async (id) => ({ ...ledger.get(id) }));
  wompiApi.findTransactionsByReference.mockImplementation(async (ref) => [...ledger.values()].filter((tx) => tx.reference === ref));
});
afterEach(async () => {
  const pending = jest.requireMock('@vercel/functions').__pending;
  while (pending.length) await Promise.allSettled(pending.splice(0));
});
afterAll(async () => {
  await prisma.sessionPackage.deleteMany({ where: { tutorId: { in: tutors } } });
  await prisma.paymentIntent.deleteMany({ where: { reference: { in: references } } });
  for (const [key, value] of [['NEXT_PUBLIC_PREPAID_PACKAGES', saved.flag], ['WOMPI_EVENTS_SECRET', saved.events]]) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await prisma.$disconnect();
});

const post = (route, body, user) => route(new Request('http://int.local/api', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(user ? authHeaders(user) : {}) },
  body: JSON.stringify(body),
}));

async function setup() {
  const [tutor, student, course] = await Promise.all([createTutor(), createUser(), createCourse({ basePrice: 45000 })]);
  await offerCourse(tutor, course);
  tutors.push(tutor.id);
  const checkout = async (extra = {}, user = student) => {
    const res = await post(checkoutRoute, { tutorId: tutor.id, courseId: course.id, hours: 8, acceptTerms: true, ...extra }, user);
    const json = await res.json();
    if (json.checkout) references.push(json.checkout.reference);
    return { status: res.status, ...json };
  };
  const packages = () => prisma.sessionPackage.findMany({ where: { tutorId: tutor.id } });
  return { tutor, student, course, checkout, packages };
}

function charge({ reference, amountInCents }, overrides = {}) {
  const tx = { id: `int-tx-${randomUUID()}`, reference, amount_in_cents: amountInCents, status: 'APPROVED', created_at: new Date().toISOString(), ...overrides };
  ledger.set(tx.id, tx);
  return tx;
}

const confirm = (tx, user) => post(confirmRoute, { reference: tx.reference, transactionData: { id: tx.id } }, user);

function webhook(tx) {
  const timestamp = Math.floor(Date.now() / 1000);
  const checksum = createHash('sha256').update(`${tx.id}${tx.status}${tx.amount_in_cents}${timestamp}${EVENTS_SECRET}`).digest('hex');
  return post(webhookRoute, {
    event: 'transaction.updated',
    data: { transaction: tx },
    timestamp,
    signature: { properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'], checksum },
  });
}

it.each([
  // hours, charge, discount, tutor's part of it
  [3, 121_500, 10, 100],
  [8, 306_000, 15, 100],
  [12, 432_000, 20, 75],
])('%i h: charges %i once and creates the package', async (hours, amount, percent, share) => {
  const ctx = await setup();
  const { status, checkout } = await ctx.checkout({ hours, amount: 1 }); // a client amount is ignored
  expect(status).toBe(200);
  expect(checkout.amountInCents).toBe(amount * 100);
  expect(await ctx.packages()).toHaveLength(0); // nothing before the charge

  const tx = charge(checkout);
  const res = await confirm(tx, ctx.student);
  expect(res.status).toBe(200);
  expect((await res.json()).result.package).toMatchObject({ hours, amount, tutor: { id: ctx.tutor.id }, course: { id: ctx.course.id } });

  const [pkg] = await ctx.packages();
  expect(pkg).toMatchObject({ studentId: ctx.student.id, committedMinutes: hours * 60, status: 'ACTIVE', wompiId: tx.id, intentReference: tx.reference });
  expect([pkg.amount, pkg.pricePerHour, pkg.discountPercent, pkg.tutorSharePercent].map(Number)).toEqual([amount, 45000, percent, share]);
  expect(pkg.termsAcceptedAt).toBeInstanceOf(Date);
  expect(pkg.expiresAt).toEqual(prepaidExpiresAt(pkg.paidAt));
  expect((await storedIntent(tx.reference)).consumedAt).toEqual(pkg.paidAt);
  expect(await prisma.payment.count({ where: { tutorId: ctx.tutor.id } })).toBe(0); // sessions create their own later
});

it('webhook and confirm-payment at once, plus repeats, leave one package and one notice each', async () => {
  const ctx = await setup();
  const tx = charge((await ctx.checkout()).checkout);
  const answers = await Promise.all([webhook(tx), confirm(tx, ctx.student), webhook(tx), confirm(tx, ctx.student)]);
  expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200]);
  expect((await webhook(tx)).status).toBe(200);
  await expect(reconcileTransaction({ transactionId: tx.id })).resolves.toMatchObject({ outcome: 'ALREADY_PROCESSED' });
  expect(await ctx.packages()).toHaveLength(1);

  await Promise.allSettled(jest.requireMock('@vercel/functions').__pending.splice(0));
  for (const userId of [ctx.student.id, ctx.tutor.id]) {
    expect(await prisma.notification.count({ where: { userId, type: 'package_purchased' } })).toBe(1);
  }
});

it('the sweeper creates the package when the student closed the page and the webhook never came', async () => {
  const ctx = await setup();
  const tx = charge((await ctx.checkout()).checkout);
  await prisma.paymentIntent.update({ where: { reference: tx.reference }, data: { createdAt: new Date(Date.now() - 30 * 60_000) } });
  const { items } = await sweepUnconsumedIntents();
  expect(items).toContainEqual({ reference: tx.reference, kind: 'package', outcome: 'FULFILLED', reason: null });
  expect(await ctx.packages()).toHaveLength(1);
});

it('keeps the price and the deal of the checkout even if both change before the charge is approved', async () => {
  const ctx = await setup();
  const tx = charge((await ctx.checkout()).checkout);
  await prisma.course.update({ where: { id: ctx.course.id }, data: { basePrice: 60000 } });
  await upsertSchedule(ctx.tutor.id, { acceptsPackages: false });
  await expect(reconcileTransaction({ transactionId: tx.id })).resolves.toMatchObject({ outcome: 'FULFILLED', packageId: expect.any(String) });
  expect((await ctx.packages()).map((p) => [Number(p.amount), Number(p.pricePerHour)])).toEqual([[306000, 45000]]);
});

it('refuses a wrong amount, a second charge on the same intent and a declined one', async () => {
  const ctx = await setup();
  const { checkout } = await ctx.checkout();
  await webhook(charge(checkout, { amount_in_cents: 100 }));
  expect((await confirm(charge(checkout, { status: 'DECLINED' }), ctx.student)).status).toBe(400);
  expect((await confirm(charge(checkout), await createUser())).status).toBe(403); // someone else's purchase
  expect(await ctx.packages()).toHaveLength(0);

  expect((await confirm(charge(checkout), ctx.student)).status).toBe(200);
  const again = await confirm(charge(checkout), ctx.student);
  expect([again.status, (await again.json()).error]).toEqual([409, 'INTENT_CONSUMED']);
  expect(await ctx.packages()).toHaveLength(1);
});

it('two different charges at once on one intent create one package and flag the other', async () => {
  const ctx = await setup();
  const { checkout } = await ctx.checkout();
  const answers = await Promise.all([confirm(charge(checkout), ctx.student), confirm(charge(checkout), ctx.student)]);
  expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await ctx.packages()).toHaveLength(1);
});

it('refuses before charging', async () => {
  const ctx = await setup();
  const refusal = async (extra, user) => { const r = await ctx.checkout(extra, user); return [r.status, r.error]; };
  expect(await refusal({ acceptTerms: false })).toEqual([400, 'TERMS_NOT_ACCEPTED']);
  expect(await refusal({ hours: 2 })).toEqual([400, 'PACKAGE_INVALID_HOURS']);
  expect(await refusal({ hours: 3.5 })).toEqual([400, 'INVALID_BODY']);
  expect(await refusal({}, ctx.tutor)).toEqual([409, 'SELF_BOOKING']);
  expect(await refusal({ courseId: randomUUID() })).toEqual([404, 'COURSE_NOT_FOUND']);
  expect(await refusal({ courseId: (await createCourse()).id })).toEqual([409, 'COURSE_NOT_OFFERED']);
  expect((await post(checkoutRoute, {})).status).toBe(401);

  await upsertSchedule(ctx.tutor.id, { acceptsPackages: false });
  expect(await refusal({})).toEqual([409, 'PACKAGE_TUTOR_DECLINED']);
  await prisma.user.update({ where: { id: ctx.tutor.id }, data: { isActive: false } });
  expect(await refusal({})).toEqual([409, 'TUTOR_NOT_APPROVED']);
  delete process.env.NEXT_PUBLIC_PREPAID_PACKAGES;
  expect(await refusal({})).toEqual([404, 'PURCHASE_CLOSED']);
  expect(references.length).toBeGreaterThan(0);
  expect(await prisma.paymentIntent.count({ where: { metadata: { path: ['tutorId'], equals: ctx.tutor.id } } })).toBe(0);
});

it('a prepaid package never enters the manual-package flow', async () => {
  const ctx = await setup();
  await confirm(charge((await ctx.checkout()).checkout), ctx.student);
  const [pkg] = await ctx.packages();
  expect((await listPackages()).map((p) => p.id)).not.toContain(pkg.id);
  await expect(closePackage({ adminId: ctx.student.id, id: pkg.id })).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
  await expect(resolveForBooking({
    packageId: pkg.id, studentId: ctx.student.id, tutorId: ctx.tutor.id, courseId: ctx.course.id, durationMinutes: 60,
  })).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
});
