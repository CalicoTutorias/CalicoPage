/**
 * Booking on prepaid package hours (plan F5-B, B4) through the real route on a
 * real Postgres: the balance, the tutor's pay, the slot rules, and concurrent
 * bookings that must never spend the same hour twice.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import { fulfilPaidPackage } from '@/lib/services/package-checkout.service';
import { prepaidPurchase } from '@/shared/payments/prepaid-package';
import { POST as bookRoute } from '@/app/api/packages/[id]/sessions/route';
import { authHeaders, createCourse, createTutorWithAvailability, createUser, offerCourse, slotAt } from './helpers/factory';

jest.mock('@vercel/functions', () => {
  const pending = [];
  return { ...jest.requireActual('@vercel/functions'), waitUntil: (p) => void pending.push(p), __pending: pending };
});
jest.mock('@/lib/services/calico-calendar.service', () => ({
  createTutoringSessionEvent: jest.fn().mockResolvedValue({ success: true, eventId: 'evt', meetLink: 'https://meet.google.com/abc' }),
}));
jest.mock('@/lib/services/email.service', () => ({ sendSessionConfirmedEmail: jest.fn().mockResolvedValue({ success: true }) }));

const HOUR = 3_600_000;
const tutors = [];

afterEach(async () => {
  jest.restoreAllMocks();
  const pending = jest.requireMock('@vercel/functions').__pending;
  while (pending.length) await Promise.allSettled(pending.splice(0));
});
afterAll(async () => {
  const mine = { where: { tutorId: { in: tutors } } };
  await prisma.payment.deleteMany(mine);
  await prisma.notification.deleteMany({ where: { session: { tutorId: { in: tutors } } } });
  await prisma.session.deleteMany(mine);
  await prisma.sessionPackage.deleteMany(mine);
  await prisma.$disconnect();
});

/** A student with a package of `hours` already paid. */
async function setup(hours, { paidAt = new Date() } = {}) {
  const [tutor, student, course] = await Promise.all([createTutorWithAvailability(), createUser(), createCourse({ basePrice: 45000 })]);
  await offerCourse(tutor, course);
  tutors.push(tutor.id);
  const buy = prepaidPurchase({ pricePerHour: 45000, hours });
  const reference = `PKG-int-${randomUUID()}`;
  const stored = await prisma.paymentIntent.create({ data: { reference, kind: 'package', metadata: {
    kind: 'package', studentId: student.id, tutorId: tutor.id, courseId: course.id, committedMinutes: buy.committedMinutes,
    pricePerHour: '45000', discountPercent: buy.discountPercent, tutorSharePercent: buy.tutorSharePercent,
    originalAmount: String(buy.originalAmount), discountAmount: String(buy.discountAmount), termsAcceptedAt: paidAt.toISOString(),
  } } });
  const { package: pkg } = await fulfilPaidPackage({ id: `int-tx-${randomUUID()}`, reference, amount_in_cents: buy.amount * 100 }, stored, paidAt);

  /** Book `hours` at `time`, `day` days from today. */
  const book = async ({ day = 3, time = '10:00', length = 1, user = student, body = {} } = {}) => {
    const { startTimestamp } = slotAt({ daysFromToday: day, time });
    const endTimestamp = new Date(new Date(startTimestamp).getTime() + length * HOUR).toISOString();
    const res = await bookRoute(
      new Request('http://int.local/api', {
        method: 'POST', headers: authHeaders(user),
        body: JSON.stringify({ startTimestamp, endTimestamp, topicsToReview: 'Árboles', ...body }),
      }),
      { params: Promise.resolve({ id: pkg.id }) },
    );
    return { status: res.status, ...(await res.json()) };
  };
  const payments = () => prisma.payment.findMany({ where: { packageId: pkg.id }, orderBy: { createdAt: 'asc' } });
  return { tutor, student, course, pkg, buy, book, payments };
}

it('takes the hours from the package without charging, and waits for the tutor like a paid session', async () => {
  const ctx = await setup(8);
  const res = await ctx.book({ length: 1.5 });
  expect(res).toMatchObject({ status: 200, success: true, payment: { amount: 57_375 }, package: { id: ctx.pkg.id, remainingMinutes: 390 } });
  expect(res.session).toMatchObject({ status: 'Pending', courseId: ctx.course.id, tutorId: ctx.tutor.id, topicsToReview: 'Árboles' });

  const [payment] = await ctx.payments();
  expect(payment).toMatchObject({ sessionId: res.session.id, studentId: ctx.student.id, status: 'paid', wompiId: null, tutorPayoutStatus: 'pending' });
  expect([payment.amount, payment.originalAmount, payment.discountAmount, payment.tutorPayoutBase, payment.tutorPayoutAmount].map(Number))
    .toEqual([57_375, 67_500, 10_125, 57_375, 45_900]);
  const profile = await prisma.tutorProfile.findUnique({ where: { userId: ctx.tutor.id } });
  expect(Number(profile.nextPayment)).toBe(57_375);
});

it.each([
  // hours, what the tutor gets for all of them
  [3, 97_200],
  [12, 367_200],
])('%i h booked to the end add up to exactly what was paid', async (hours, tutorTotal) => {
  const ctx = await setup(hours);
  const lengths = hours === 3 ? [1.5, 1.5] : [2, 2, 2, 2, 1.5, 1.5, 1];
  for (const [i, length] of lengths.entries()) expect((await ctx.book({ day: 3 + i, length })).status).toBe(200);
  const rows = await ctx.payments();
  expect(rows.reduce((acc, p) => acc + Number(p.amount), 0)).toBe(ctx.buy.amount);
  expect(rows.reduce((acc, p) => acc + Number(p.tutorPayoutAmount), 0)).toBe(tutorTotal);
  expect(await ctx.book({ day: 20 })).toMatchObject({ status: 409, error: 'PACKAGE_HOURS_EXCEEDED' });
});

it('bookings at the same time never spend an hour twice', async () => {
  const ctx = await setup(3);
  const answers = await Promise.all([3, 4, 5, 6, 7].map((day) => ctx.book({ day })));
  const booked = answers.filter((a) => a.status === 200).length;
  expect(answers.filter((a) => a.status !== 200).every((a) => a.status === 409)).toBe(true);
  expect(booked).toBeGreaterThan(0);
  expect(booked).toBeLessThanOrEqual(3);
  expect(await ctx.payments()).toHaveLength(booked);
  expect(await prisma.session.count({ where: { tutorId: ctx.tutor.id } })).toBe(booked); // no session without its payment
});

it('two bookings for the last hour: one gets it', async () => {
  const ctx = await setup(3);
  expect((await ctx.book({ length: 2 })).status).toBe(200);
  const answers = await Promise.all([ctx.book({ day: 5 }), ctx.book({ day: 6 })]);
  expect(answers.map((a) => a.error ?? 'ok').sort()).toEqual(['PACKAGE_HOURS_EXCEEDED', 'ok']);
  expect((await ctx.payments()).reduce((acc, p) => acc + Number(p.amount), 0)).toBe(ctx.buy.amount);
});

it('a double click on the same slot books it once', async () => {
  const ctx = await setup(3);
  const answers = await Promise.all([ctx.book(), ctx.book()]);
  expect(answers.map((a) => a.error ?? 'ok').sort()).toEqual(['SESSION_CONFLICT', 'ok']);
  expect(await ctx.payments()).toHaveLength(1);
});

it('keeps the slot rules, and a refusal spends nothing', async () => {
  const ctx = await setup(3);
  const refusal = async (args) => { const r = await ctx.book(args); return [r.status, r.error]; };
  expect(await refusal({ time: '20:00' })).toEqual([409, 'OUTSIDE_AVAILABILITY']);
  expect(await refusal({ time: '10:15' })).toEqual([409, 'INVALID_TIMES']);
  expect(await refusal({ day: -1 })).toEqual([409, 'INVALID_TIMES']);
  expect(await refusal({ length: 3 })).toEqual([409, 'INVALID_DURATION']);
  expect(await refusal({ body: { topicsToReview: ' ' } })).toEqual([400, 'INVALID_BODY']);
  expect(await refusal({ user: await createUser() })).toEqual([404, 'PACKAGE_NOT_FOUND']); // someone else's
  expect(await ctx.payments()).toHaveLength(0);

  // 1 h out of 1 h 30 would strand 30 minutes.
  expect((await ctx.book({ length: 1.5 })).status).toBe(200);
  expect(await refusal({ day: 5 })).toEqual([409, 'PACKAGE_DURATION_NOT_ALLOWED']);
  await prisma.sessionPackage.update({ where: { id: ctx.pkg.id }, data: { status: 'CLOSED' } });
  expect(await refusal({ day: 5, length: 1.5 })).toEqual([409, 'PACKAGE_CLOSED']);
});

it('no session after the package expires', async () => {
  const ctx = await setup(3);
  await prisma.sessionPackage.update({ where: { id: ctx.pkg.id }, data: { expiresAt: slotAt({ daysFromToday: 5, time: '00:00' }).startTimestamp } });
  expect(await ctx.book({ day: 6 })).toMatchObject({ status: 409, error: 'PACKAGE_EXPIRED' });
  expect((await ctx.book({ day: 4 })).status).toBe(200);
});

it('an hour the student gave back in time can be booked again; one lost in the last hour cannot', async () => {
  const ctx = await setup(3);
  const first = await ctx.book({ length: 2 });
  await prisma.session.update({ where: { id: first.session.id }, data: { status: 'Canceled', cancellationRule: 'Early' } });
  const again = await ctx.book({ day: 4, length: 2 });
  expect(again.package.remainingMinutes).toBe(60);
  await prisma.session.update({ where: { id: again.session.id }, data: { status: 'Canceled', cancellationRule: 'Late' } });
  expect(await ctx.book({ day: 5, length: 2 })).toMatchObject({ error: 'PACKAGE_HOURS_EXCEEDED' });
});

it('if the payment cannot be written there is no session either', async () => {
  const ctx = await setup(3);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  // Two hours at this price do not fit in payments.original_amount: the database refuses the row.
  await prisma.sessionPackage.update({ where: { id: ctx.pkg.id }, data: { pricePerHour: 99_999_999 } });
  expect((await ctx.book({ length: 2 })).status).toBe(500);
  expect(await prisma.session.count({ where: { tutorId: ctx.tutor.id } })).toBe(0);
});
