/**
 * What happens to the hours of a prepaid package (plan F5-B, B5) on a real
 * Postgres: cancellations, "No llegó", moving a session, expiry, refunds and
 * another tutor.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import { fulfilPaidPackage } from '@/lib/services/package-checkout.service';
import { bookWithPackage } from '@/lib/services/package-booking.service';
import { cancel } from '@/lib/services/session-cancellation.service';
import { cancelSession } from '@/lib/services/admin-session-detail.service';
import * as noShowService from '@/lib/services/session-no-show.service';
import { settlePenalties } from '@/lib/services/no-show-penalty.service';
import { propose } from '@/lib/services/session-reschedule.service';
import { runPackageExpiry } from '@/lib/services/package-lifecycle.service';
import { findPayments } from '@/lib/repositories/payouts.repository';
import { prepaidBalance, prepaidPurchase } from '@/shared/payments/prepaid-package';
import { GET as listRoute } from '@/app/api/packages/route';
import { POST as refundRoute } from '@/app/api/packages/[id]/refund/route';
import { POST as adminRefundRoute } from '@/app/api/admin/packages/[id]/refund/route';
import { GET as adminTutorsRoute, POST as adminTutorRoute } from '@/app/api/admin/packages/[id]/tutor/route';
import { GET as adminListRoute } from '@/app/api/admin/packages/route';
import { authHeaders, createCourse, createTutorWithAvailability, createUser, offerCourse, slotAt, tutorConfirms } from './helpers/factory';

jest.mock('@vercel/functions', () => ({ ...jest.requireActual('@vercel/functions'), waitUntil: (p) => void Promise.resolve(p).catch(() => {}) }));
jest.mock('@/lib/services/calico-calendar.service', () => ({
  createTutoringSessionEvent: jest.fn().mockResolvedValue({ success: true, eventId: 'evt', meetLink: 'https://meet.google.com/abc' }),
  cancelTutoringSessionEvent: jest.fn().mockResolvedValue({}),
}));
jest.mock('@/lib/services/email.service');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const tutors = [];
let admin;

beforeAll(async () => {
  admin = await createUser({ role: 'ADMIN' });
  jest.requireMock('@/lib/services/email.service').sendSessionConfirmedEmail.mockResolvedValue({ success: true });
});
afterAll(async () => {
  const mine = { where: { tutorId: { in: tutors } } };
  await prisma.payment.deleteMany(mine);
  await prisma.session.deleteMany(mine);
  await prisma.sessionPackage.deleteMany(mine);
  await prisma.$disconnect();
});

/** Past the days in which everything is refunded. */
const boughtLongAgo = (pkg) => prisma.sessionPackage.update({ where: { id: pkg.id }, data: { paidAt: new Date(Date.now() - 20 * DAY) } });

/** 3 h paid at 45,000 (121,500), nothing booked. */
async function setup(hours = 3) {
  const [tutor, student, course] = await Promise.all([createTutorWithAvailability(), createUser(), createCourse({ basePrice: 45000 })]);
  await offerCourse(tutor, course);
  tutors.push(tutor.id);
  const buy = prepaidPurchase({ pricePerHour: 45000, hours });
  const reference = `PKG-int-${randomUUID()}`;
  const stored = await prisma.paymentIntent.create({ data: { reference, kind: 'package', metadata: {
    kind: 'package', studentId: student.id, tutorId: tutor.id, courseId: course.id, committedMinutes: buy.committedMinutes,
    pricePerHour: '45000', discountPercent: buy.discountPercent, tutorSharePercent: buy.tutorSharePercent,
    originalAmount: String(buy.originalAmount), discountAmount: String(buy.discountAmount), termsAcceptedAt: new Date().toISOString(),
  } } });
  const { package: pkg } = await fulfilPaidPackage({ id: `int-tx-${randomUUID()}`, reference, amount_in_cents: buy.amount * 100 }, stored, new Date());

  const book = async (day = 3, length = 1) => {
    const { startTimestamp } = slotAt({ daysFromToday: day, time: '10:00' });
    const { session } = await bookWithPackage({
      packageId: pkg.id, studentId: student.id, startTimestamp, topicsToReview: 'Árboles',
      endTimestamp: new Date(new Date(startTimestamp).getTime() + length * HOUR),
    });
    return tutorConfirms(session);
  };
  const state = () => prisma.sessionPackage.findUnique({ where: { id: pkg.id }, include: { payments: { include: { session: true } } } });
  const left = async () => { const p = await state(); return prepaidBalance(p, p.payments).remainingMinutes; };
  const paymentOf = (session) => prisma.payment.findFirst({ where: { sessionId: session.id } });
  return { tutor, student, course, pkg, book, state, left, paymentOf };
}

/** Moves a booked session so that it starts `minutes` from now. */
const startsIn = (session, minutes) => prisma.session.update({
  where: { id: session.id },
  data: { startTimestamp: new Date(Date.now() + minutes * 60_000), endTimestamp: new Date(Date.now() + minutes * 60_000 + HOUR) },
});
const post = async (route, id, user, body) => {
  const res = await route(
    new Request('http://int.local/api', { method: 'POST', headers: authHeaders(user), body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) },
  );
  return { status: res.status, ...(await res.json()) };
};
const payable = async (tutorId) => (await findPayments({ payout: 'pending', limit: 100 })).items.filter((p) => p.tutor.id === tutorId).map((p) => p.id);
const told = (user, type) => prisma.notification.findMany({ where: { userId: user.id, type } });

describe('canceling', () => {
  it('with an hour or more the hours return, with nothing to refund or pay', async () => {
    const ctx = await setup();
    const session = await ctx.book();
    expect(await ctx.left()).toBe(120);
    const res = await cancel({ sessionId: session.id, userId: ctx.student.id, reason: 'x', expectHoursReturned: true });
    expect(res).toMatchObject({ waitingForRefund: false, refund: { amount: 0, percent: 0, fromPackage: true, hoursReturned: true } });
    expect(await ctx.left()).toBe(180);
    expect(await ctx.paymentOf(session)).toMatchObject({ refundStatus: 'None', refundAmount: null });
    expect(await payable(ctx.tutor.id)).toEqual([]);
  });

  it('in the last hour they are lost and the tutor is paid in full, but never by surprise', async () => {
    const ctx = await setup();
    const session = await ctx.book();
    await startsIn(session, 30);
    const args = { sessionId: session.id, userId: ctx.student.id, reason: 'x' };
    await expect(cancel({ ...args, expectHoursReturned: true })).rejects.toMatchObject({ code: 'HOURS_NOT_RETURNED' });
    expect(await cancel(args)).toMatchObject({ refund: { amount: 0, hoursReturned: false } });
    expect(await ctx.left()).toBe(120);
    const payment = await ctx.paymentOf(session);
    expect([payment.refundStatus, Number(payment.tutorPayoutAmount)]).toEqual(['None', 32_400]);
    expect(await payable(ctx.tutor.id)).toEqual([payment.id]);
  });

  it('by the tutor or by Calico they return', async () => {
    const ctx = await setup();
    const [a, b] = [await ctx.book(3), await ctx.book(4)];
    expect(await cancel({ sessionId: a.id, userId: ctx.tutor.id, reason: 'x' })).toMatchObject({ waitingForRefund: false, refund: { hoursReturned: true } });
    expect(await cancelSession({ sessionId: b.id, adminId: admin.id, reason: 'x' })).toMatchObject({ refundPending: false, hoursReturned: true });
    expect(await ctx.left()).toBe(180);
    expect((await told(ctx.student, 'session_cancelled')).every((n) => n.message.includes('volvieron a tu paquete'))).toBe(true);
  });
});

describe('"No llegó"', () => {
  const decide = async (ctx, outcome, reporter) => {
    const session = await ctx.book();
    await startsIn(session, -120);
    await noShowService.report({ sessionId: session.id, userId: reporter.id });
    await noShowService.decide({ sessionId: session.id, outcome, adminId: admin.id });
    return session;
  };

  it('the student: the hour is spent and the tutor is paid in full', async () => {
    const ctx = await setup();
    const session = await decide(ctx, 'studentAbsent', ctx.tutor);
    expect(await ctx.left()).toBe(120);
    expect(Number((await ctx.paymentOf(session)).tutorPayoutAmount)).toBe(32_400);
  });

  it('the tutor: the hour returns, and there is no 30 % because no money does', async () => {
    const ctx = await setup();
    const session = await decide(ctx, 'tutorRefund', ctx.student);
    expect(await ctx.left()).toBe(180);
    expect((await ctx.paymentOf(session)).refundStatus).toBe('None');
    const next = await ctx.book(5);
    await startsIn(next, -120);
    await prisma.sessionNoShow.updateMany({ where: { tutorId: ctx.tutor.id }, data: { decidedAt: new Date(Date.now() - DAY) } });
    await settlePenalties();
    expect(Number((await ctx.paymentOf(next)).tutorPayoutAmount)).toBe(32_400);
  });

  it('the tutor, in a package already closed: the money goes back', async () => {
    const ctx = await setup();
    const session = await ctx.book();
    await startsIn(session, -120);
    await noShowService.report({ sessionId: session.id, userId: ctx.student.id });
    await prisma.sessionPackage.update({ where: { id: ctx.pkg.id }, data: { status: 'CLOSED' } });
    await noShowService.decide({ sessionId: session.id, outcome: 'tutorRefund', adminId: admin.id });
    const payment = await ctx.paymentOf(session);
    expect([payment.refundStatus, Number(payment.refundAmount)]).toEqual(['Pending', 40_500]);
  });
});

it('a session moves only to a time before the package expires', async () => {
  const ctx = await setup();
  const session = await ctx.book();
  await prisma.sessionPackage.update({ where: { id: ctx.pkg.id }, data: { expiresAt: new Date(Date.now() + 10 * DAY) } });
  const move = (days) => propose({ sessionId: session.id, userId: ctx.student.id, startTimestamp: slotAt({ daysFromToday: days, time: '15:00' }).startTimestamp });
  await expect(move(12)).rejects.toMatchObject({ code: 'PACKAGE_EXPIRED' });
  expect((await move(6)).request.toStart).toBeTruthy();
});

describe('expiry', () => {
  const expireIn = (ctx, days) => prisma.sessionPackage.update({ where: { id: ctx.pkg.id }, data: { expiresAt: new Date(Date.now() + days * DAY) } });

  it('tells the student once, 30 days before, and only with hours left', async () => {
    const ctx = await setup();
    await expireIn(ctx, 31);
    await runPackageExpiry();
    expect(await told(ctx.student, 'package_expiring')).toHaveLength(0);
    await expireIn(ctx, 29);
    await Promise.all([runPackageExpiry(), runPackageExpiry()]);
    await runPackageExpiry();
    const notices = await told(ctx.student, 'package_expiring');
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toContain('Te quedan 3 h');
  });

  it('closes 3 days after, once every session ended, and keeps what was not used', async () => {
    const ctx = await setup();
    const session = await ctx.book();
    await expireIn(ctx, -2);
    await runPackageExpiry();
    expect((await ctx.state()).status).toBe('ACTIVE');
    await expireIn(ctx, -4);
    await runPackageExpiry();
    expect((await ctx.state()).status).toBe('ACTIVE'); // a session still open
    await prisma.session.update({ where: { id: session.id }, data: { status: 'Completed' } });
    await runPackageExpiry();
    const pkg = await ctx.state();
    expect([pkg.status, pkg.closeReason, pkg.usedMinutes, Number(pkg.forfeitedAmount), pkg.refundStatus]).toEqual(['CLOSED', 'Expired', 60, 81_000, 'None']);
    expect(await told(ctx.student, 'package_expired')).toHaveLength(1);
  });
});

describe('refund', () => {
  const llave = { refundMethod: 'llave', refundMethodDetails: '@int' };

  it('everything in the first 5 business days', async () => {
    const ctx = await setup();
    expect(await post(refundRoute, ctx.pkg.id, ctx.student, llave)).toMatchObject({ status: 200, package: { closeReason: 'Refunded', refund: { status: 'Pending', amount: 121_500 } } });
  });

  it('later, 95 % with no hour used, once', async () => {
    const ctx = await setup();
    await boughtLongAgo(ctx.pkg);
    const ask = (user = ctx.student, body = llave) => post(refundRoute, ctx.pkg.id, user, body);
    expect(await ask(await createUser())).toMatchObject({ status: 404 });
    expect(await ask(ctx.student, { refundMethod: 'llave' })).toMatchObject({ status: 400, error: 'REFUND_DETAILS_REQUIRED' });
    const session = await ctx.book();
    expect(await ask()).toMatchObject({ status: 409, error: 'PACKAGE_STARTED' });
    await cancel({ sessionId: session.id, userId: ctx.student.id, reason: 'x' });
    const answers = await Promise.all([ask(), ask()]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect(answers.find((a) => a.status === 200).package).toMatchObject({ status: 'CLOSED', closeReason: 'Refunded', refund: { status: 'Pending', amount: 115_425, method: 'llave' } });
    await expect(ctx.book(6)).rejects.toMatchObject({ code: 'PACKAGE_CLOSED' });
  });

  it('a booking and a refund at the same time: only one happens', async () => {
    const ctx = await setup();
    const [booked, refunded] = await Promise.allSettled([ctx.book(), post(refundRoute, ctx.pkg.id, ctx.student, llave)]);
    expect([booked.status === 'fulfilled', refunded.value.status === 200].filter(Boolean)).toHaveLength(1);
  });

  it('Calico gives back every hour left, then the student says how', async () => {
    const ctx = await setup();
    const session = await ctx.book();
    const give = (user = admin) => post(adminRefundRoute, ctx.pkg.id, user, { reason: 'El tutor no sigue' });
    expect((await give(ctx.student)).status).toBe(403);
    expect(await give()).toMatchObject({ status: 409, error: 'PACKAGE_HAS_SESSIONS' });
    await prisma.session.update({ where: { id: session.id }, data: { status: 'Completed' } });
    expect((await give()).package.refund).toEqual({ status: 'Pending', amount: 81_000, method: null });
    expect((await post(refundRoute, ctx.pkg.id, ctx.student, llave)).package.refund.method).toBe('llave');
    expect((await post(refundRoute, ctx.pkg.id, ctx.student, llave)).status).toBe(409);
  });
});

it('another tutor takes the hours left; what was given stays with the first', async () => {
  const ctx = await setup();
  const given = await ctx.book();
  const other = await createTutorWithAvailability();
  tutors.push(other.id);
  const change = () => post(adminTutorRoute, ctx.pkg.id, admin, { tutorId: other.id });
  expect(await change()).toMatchObject({ status: 409, error: 'TUTOR_NOT_OFFERING' });
  await offerCourse(other, ctx.course);
  await prisma.schedule.update({ where: { userId: other.id }, data: { acceptsPackages: false } });
  expect(await change()).toMatchObject({ status: 409, error: 'PACKAGE_TUTOR_DECLINED' });
  await prisma.schedule.update({ where: { userId: other.id }, data: { acceptsPackages: true } });
  expect(await change()).toMatchObject({ status: 409, error: 'PACKAGE_HAS_SESSIONS' });
  await prisma.session.update({ where: { id: given.id }, data: { status: 'Completed' } });
  expect(await change()).toMatchObject({ status: 200, package: { tutor: { id: other.id }, remainingMinutes: 120 } });
  const next = await ctx.book(5);
  expect([next.tutorId, (await ctx.paymentOf(next)).tutorId, (await ctx.paymentOf(given)).tutorId]).toEqual([other.id, other.id, ctx.tutor.id]);
});

it('GET /api/packages: each student sees only their packages, with what they can do today', async () => {
  const mine = await setup(3);
  const list = async (user) => (await (await listRoute(new Request('http://t/api/packages', { headers: authHeaders(user) }))).json()).packages;
  expect(await list(mine.student)).toEqual([expect.objectContaining({
    status: 'ACTIVE', hours: 3, remainingMinutes: 180, amount: 121500, durations: [60, 90, 120], refundable: 121500, refund: null,
    tutor: expect.objectContaining({ id: mine.tutor.id }), course: expect.objectContaining({ id: mine.course.id }),
  })]);
  await boughtLongAgo(mine.pkg);
  expect(await list(mine.student)).toEqual([expect.objectContaining({ amount: 121500, refundable: 115425 })]);
  expect(await list(mine.tutor)).toEqual([]);
  await prisma.sessionPackage.updateMany({ where: { studentId: mine.student.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  expect(await list(mine.student)).toEqual([expect.objectContaining({ durations: [], refundable: 0 })]);
  expect((await listRoute(new Request('http://t/api/packages'))).status).toBe(401);
});

describe('the admin list', () => {
  const list = async (query, user = admin) => {
    const res = await adminListRoute(new Request(`http://t/api/admin/packages?${new URLSearchParams(query)}`, { headers: authHeaders(user) }));
    return { status: res.status, ...(await res.json()) };
  };

  it('finds a package by student, tutor or course, and says what can be done with it', async () => {
    const ctx = await setup(3);
    for (const search of [ctx.student.email.toUpperCase(), ctx.course.code]) {
      expect(await list({ search, status: 'ACTIVE' })).toMatchObject({ total: 1, items: [{
        id: ctx.pkg.id, hours: 3, remainingMinutes: 180, amount: 121_500, refundable: 121_500, openSessions: [], blocked: { refund: null, tutor: null },
        student: { email: ctx.student.email }, tutor: { id: ctx.tutor.id },
      }] });
    }
    expect(await list({ search: ctx.student.email, status: 'CLOSED' })).toMatchObject({ total: 0, items: [] });

    const booked = await ctx.book();
    expect((await list({ search: ctx.student.email })).items[0]).toMatchObject({
      refundable: 81_000, openSessions: [{ id: booked.id, ended: false }],
      blocked: { refund: 'PACKAGE_HAS_SESSIONS', tutor: 'PACKAGE_HAS_SESSIONS' },
    });

    // What it announces is what the actions answer.
    await cancelSession({ sessionId: booked.id, adminId: admin.id, reason: 'x' });
    expect(await post(adminRefundRoute, ctx.pkg.id, admin, { reason: 'x' })).toMatchObject({ status: 200, package: { refund: { amount: 121_500 } } });
    expect((await list({ search: ctx.student.email })).items[0]).toMatchObject({
      status: 'CLOSED', refund: { status: 'Pending', amount: 121_500 }, blocked: { refund: 'PACKAGE_CLOSED', tutor: 'PACKAGE_CLOSED' },
    });
  });

  it('an expired one can still be refunded, but not given to another tutor', async () => {
    const ctx = await setup(3);
    await prisma.sessionPackage.update({ where: { id: ctx.pkg.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await list({ search: ctx.student.email })).items[0].blocked).toEqual({ refund: null, tutor: 'PACKAGE_EXPIRED' });
  });

  it('offers the other tutors of the course, saying who declined packages; only to admins', async () => {
    const ctx = await setup(3);
    const [yes, no] = [await createTutorWithAvailability(), await createTutorWithAvailability()];
    await Promise.all([offerCourse(yes, ctx.course), offerCourse(no, ctx.course)]);
    await prisma.schedule.update({ where: { userId: no.id }, data: { acceptsPackages: false } });
    const ask = async (user) => {
      const res = await adminTutorsRoute(new Request('http://t/api', { headers: authHeaders(user) }), { params: Promise.resolve({ id: ctx.pkg.id }) });
      return { status: res.status, ...(await res.json()) };
    };
    const { candidates } = await ask(admin);
    expect(Object.fromEntries(candidates.map((c) => [c.id, c.acceptsPackages]))).toEqual({ [yes.id]: true, [no.id]: false });
    expect([(await ask(ctx.student)).status, (await list({}, ctx.student)).status, (await list({ status: 'x' })).status]).toEqual([403, 403, 400]);
  });
});
