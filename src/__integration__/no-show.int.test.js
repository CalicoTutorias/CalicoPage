/**
 * "No llegó" (plan F7-A) against a real Postgres: a report freezes the money,
 * each decision leaves the session and the payment as the team decided, and
 * the 30 % penalty is charged to the tutor's next session once, and only once.
 */
import prisma from '@/lib/prisma';
import { create as createPayment } from '@/lib/repositories/payment.repository';
import { findPayments, markPayoutsAsPaid } from '@/lib/repositories/payouts.repository';
import { findSessionsToAutoComplete } from '@/lib/repositories/session.repository';
import { pendingTutorShares, sessionRefundQueue } from '@/lib/repositories/finance.repository';
import { financialStats } from '@/lib/repositories/admin-users.repository';
import { getTutorFollowUp } from '@/lib/services/tutor-follow-up.service';
import { getStudentHistory, completeSession } from '@/lib/services/session.service';
import { createReview } from '@/lib/services/review.service';
import { cancelSession, rescheduleSession } from '@/lib/services/admin-session-detail.service';
import * as noShowService from '@/lib/services/session-no-show.service';
import { listPendingPenalties, settlePenalties } from '@/lib/services/no-show-penalty.service';
import { GET as getTutorPayments } from '@/app/api/payments/tutor/[tutorId]/route';
import { authHeaders, createCourse, createSession, createUser } from './helpers/factory';

jest.mock('@/lib/services/calico-calendar.service');
jest.mock('@/lib/services/email.service');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = () => new Date();
const inFuture = (days) => new Date(Date.now() + days * DAY);

const tutors = [];
let admin;

beforeAll(async () => { admin = await createUser({ role: 'ADMIN', name: 'Int admin' }); });
afterAll(async () => {
  await prisma.payment.deleteMany({ where: { tutorId: { in: tutors } } });
  await prisma.session.deleteMany({ where: { tutorId: { in: tutors } } });
  await prisma.$disconnect();
});

async function setup() {
  const [tutor, student, course] = await Promise.all([
    createUser({ isTutorApproved: true }), createUser(), createCourse({ basePrice: 45000 }),
  ]);
  tutors.push(tutor.id);
  return { tutor, student, course };
}

/** A paid session that started `startedAgo` ms ago (negative: still to come). */
async function paidSession(ctx, { startedAgo = 2 * HOUR, status = 'Accepted', payment = {} } = {}) {
  const session = await createSession({ ...ctx, start: new Date(Date.now() - startedAgo), status });
  const row = await createPayment({
    sessionId: session.id, studentId: ctx.student.id, tutorId: ctx.tutor.id,
    amount: 45000, status: 'paid', wompiId: `tx-${session.id}`, ...payment,
  });
  return { session, payment: row };
}

const owed = async (id) => Number((await prisma.payment.findUnique({ where: { id } })).tutorPayoutAmount);
const sessionOf = (id) => prisma.session.findUnique({ where: { id } });
const reportOf = (sessionId) => prisma.sessionNoShow.findFirst({ where: { sessionId } });
const payable = async (tutorId) => (await findPayments({ payout: 'pending', limit: 100 })).items
  .filter((p) => p.tutor.id === tutorId).map((p) => p.id);
const report = (session, user) => noShowService.report({ sessionId: session.id, userId: user.id });
const decide = (session, outcome, over = {}) => noShowService.decide({ sessionId: session.id, outcome, adminId: admin.id, ...over });

/** Leaves the tutor with a pending penalty decided `decidedAgo` ms ago. */
async function withPenalty(ctx, decidedAgo = 10 * DAY) {
  const { session } = await paidSession(ctx, { startedAgo: decidedAgo + DAY });
  return prisma.sessionNoShow.create({
    data: {
      sessionId: session.id, sessionStart: session.startTimestamp, tutorId: ctx.tutor.id, absentParty: 'Tutor',
      reportedById: ctx.student.id, status: 'Confirmed', resolution: 'Refund', decidedById: admin.id,
      decidedAt: new Date(Date.now() - decidedAgo),
    },
  }).then(async (row) => {
    await prisma.session.update({ where: { id: session.id }, data: { status: 'Canceled', cancelledBy: ctx.tutor.id, cancelledAt: now() } });
    return row;
  });
}

describe('an open report', () => {
  it('holds the payout everywhere, the auto-complete, the reviews and the admin changes', async () => {
    const ctx = await setup();
    const { session, payment } = await paidSession(ctx);
    expect(await payable(ctx.tutor.id)).toEqual([payment.id]);
    const dueBefore = (await pendingTutorShares()).filter((p) => p.happened).length;

    await report(session, ctx.student);

    expect(await payable(ctx.tutor.id)).toEqual([]);
    expect((await pendingTutorShares()).filter((p) => p.happened).length).toBe(dueBefore - 1);
    await markPayoutsAsPaid([payment.id], { adminId: admin.id }).catch(() => {});
    expect((await prisma.payment.findUnique({ where: { id: payment.id } })).tutorPayoutStatus).toBe('pending');
    expect((await findSessionsToAutoComplete({ endedBefore: now() })).map((s) => s.id)).not.toContain(session.id);
    await expect(createReview(session.id, ctx.student.id, { tutorId: ctx.tutor.id, rating: 5 })).rejects.toMatchObject({ code: 'SESSION_NOT_ELIGIBLE' });
    await expect(cancelSession({ sessionId: session.id, reason: 'Prueba de bloqueo', adminId: admin.id })).rejects.toMatchObject({ code: 'NO_SHOW_OPEN' });
    await expect(rescheduleSession({ sessionId: session.id, startTimestamp: inFuture(2), adminId: admin.id })).rejects.toMatchObject({ code: 'NO_SHOW_OPEN' });
    await expect(report(session, ctx.tutor)).rejects.toMatchObject({ code: 'ALREADY_REPORTED' });
  });

  it('is only one when both sides report at the same time', async () => {
    const ctx = await setup();
    const { session } = await paidSession(ctx);

    const results = await Promise.allSettled([report(session, ctx.student), report(session, ctx.tutor)]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.sessionNoShow.count({ where: { sessionId: session.id } })).toBe(1);
  });

  it('goes back to normal when an admin says the session took place', async () => {
    const ctx = await setup();
    const { session, payment } = await paidSession(ctx);
    await report(session, ctx.student);

    await decide(session, 'dismiss');

    expect(await payable(ctx.tutor.id)).toEqual([payment.id]);
    expect(await owed(payment.id)).toBe(36000);
    expect((await listPendingPenalties()).filter((p) => p.tutor.id === ctx.tutor.id)).toEqual([]);
  });
});

describe('the student did not come', () => {
  it.each([
    ['full price', { amount: 45000 }, 21374],
    ['coupon Calico absorbs', { amount: 40500, originalAmount: 45000, discountAmount: 4500, tutorPayoutBase: 45000 }, 21445],
    ['100 % coupon', { amount: 0, originalAmount: 45000, discountAmount: 45000, tutorPayoutBase: 45000, wompiId: null }, 22500],
  ])('completes it and pays the tutor half: %s', async (_, payment, expected) => {
    const ctx = await setup();
    const paid = await paidSession(ctx, { payment });
    await getStudentHistory(ctx.student.id); // leaves a pending review
    await report(paid.session, ctx.tutor);

    await decide(paid.session, 'studentAbsent');

    expect((await sessionOf(paid.session.id)).status).toBe('Completed');
    expect(Math.round(await owed(paid.payment.id))).toBe(expected);
    expect(await payable(ctx.tutor.id)).toEqual([paid.payment.id]);
    expect(await prisma.review.count({ where: { sessionId: paid.session.id } })).toBe(0);
    const [entry] = await getStudentHistory(ctx.student.id);
    expect(entry.pendingReview).toBeNull();
    expect(await prisma.review.count({ where: { sessionId: paid.session.id } })).toBe(0);
    expect(await reportOf(paid.session.id)).toMatchObject({ status: 'Confirmed', absentParty: 'Student', resolution: 'Split' });
  });

  it('is decided once when two admins answer at the same time', async () => {
    const ctx = await setup();
    const { session, payment } = await paidSession(ctx);
    await report(session, ctx.tutor);

    const results = await Promise.allSettled([decide(session, 'studentAbsent'), decide(session, 'tutorRefund')]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const { status } = await sessionOf(session.id);
    const row = await reportOf(session.id);
    expect([status, row.resolution]).toEqual(row.resolution === 'Split' ? ['Completed', 'Split'] : ['Canceled', 'Refund']);
    expect(Math.round(await owed(payment.id))).toBe(row.resolution === 'Split' ? 21374 : 36000);
  });
});

describe('the tutor did not come', () => {
  it('refunds: canceled, charged to the tutor once and with nothing owed', async () => {
    const ctx = await setup();
    const { session, payment } = await paidSession(ctx);
    await report(session, ctx.student);

    const res = await decide(session, 'tutorRefund');

    expect(res.refundPending).toBe(true);
    expect(await sessionOf(session.id)).toMatchObject({ status: 'Canceled', cancelledBy: ctx.tutor.id });
    expect((await noShowService.getForSession({ sessionId: session.id, userId: ctx.tutor.id })).report).toMatchObject({ resolution: 'Refund', mine: false });
    expect(JSON.stringify(await sessionRefundQueue({ limit: 100 }))).toContain(payment.id); // Dinero → Devoluciones
    expect(await payable(ctx.tutor.id)).toEqual([]);
    const { tutors: rows } = await getTutorFollowUp({ period: 'all' });
    expect(rows.find((t) => t.id === ctx.tutor.id)).toMatchObject({ cancelled: 0, noShows: 1 });
    expect((await listPendingPenalties()).filter((p) => p.tutor.id === ctx.tutor.id)).toHaveLength(1);
  });

  it('works on a session the daily job had already completed, and takes its credit back', async () => {
    const ctx = await setup();
    const { session } = await paidSession(ctx);
    const earned = async () => Number((await prisma.tutorProfile.findUnique({ where: { userId: ctx.tutor.id } })).totalEarning ?? 0);
    const before = await earned();
    await completeSession(session.id, ctx.tutor.id);
    await report(session, ctx.student);

    await decide(session, 'tutorRefund');

    expect((await sessionOf(session.id)).status).toBe('Canceled');
    expect(await earned()).toBe(before);
  });

  it('reschedules with the same payment, and the new time can be reported again', async () => {
    const ctx = await setup();
    const { session, payment } = await paidSession(ctx);
    await report(session, ctx.student);
    const start = inFuture(3);

    await decide(session, 'tutorReschedule', { startTimestamp: start });

    const moved = await sessionOf(session.id);
    expect(moved).toMatchObject({ status: 'Accepted', startTimestamp: start });
    const seen = (at) => noShowService.getForSession({ sessionId: session.id, userId: ctx.student.id, now: at });
    expect(await seen(now())).toMatchObject({ canReport: false, report: { resolution: 'Reschedule', mine: true } });
    expect(await prisma.payment.findUnique({ where: { id: payment.id } })).toMatchObject({ status: 'paid', refundStatus: 'None' });
    await settlePenalties({ tutorId: ctx.tutor.id });
    expect(await owed(payment.id)).toBe(36000); // still to come
    // Moving the session has no penalty, not even on a later one already given.
    expect((await listPendingPenalties()).filter((p) => p.tutor.id === ctx.tutor.id)).toEqual([]);
    await prisma.sessionNoShow.updateMany({ where: { sessionId: session.id }, data: { decidedAt: new Date(Date.now() - 3 * DAY) } });
    const next = await paidSession(ctx, { startedAgo: DAY });
    expect(await settlePenalties({ tutorId: ctx.tutor.id })).toEqual({ applied: 0 });
    expect(await owed(next.payment.id)).toBe(36000);
    const later = new Date(start.getTime() + 20 * 60_000);
    await noShowService.report({ sessionId: session.id, userId: ctx.student.id, now: later });
    expect(await prisma.sessionNoShow.count({ where: { sessionId: session.id } })).toBe(2);
    expect((await seen(later)).report).toMatchObject({ status: 'Reported', resolution: null });
  });

  it('leaves the report open when the new time collides', async () => {
    const ctx = await setup();
    const { session } = await paidSession(ctx);
    const busy = await createSession({ ...ctx, start: inFuture(4) });
    await report(session, ctx.student);

    await expect(decide(session, 'tutorReschedule', { startTimestamp: busy.startTimestamp })).rejects.toMatchObject({ code: 'SESSION_CONFLICT' });

    expect(await reportOf(session.id)).toMatchObject({ status: 'Reported', resolution: null, decidedAt: null, absentParty: 'Tutor' });
  });
});

describe('the 30 % penalty', () => {
  it('is charged to the first session after the decision, once, even with two runs at a time', async () => {
    const ctx = await setup();
    await withPenalty(ctx);
    const before = await paidSession(ctx, { startedAgo: 10.5 * DAY }); // before the decision
    const next = await paidSession(ctx, { startedAgo: 5 * DAY });
    const after = await paidSession(ctx, { startedAgo: 2 * DAY });

    await Promise.all([settlePenalties({ tutorId: ctx.tutor.id }), settlePenalties({ tutorId: ctx.tutor.id })]);
    await settlePenalties({ tutorId: ctx.tutor.id });

    expect(await owed(before.payment.id)).toBe(36000);
    expect(await owed(next.payment.id)).toBe(31500);
    expect(await owed(after.payment.id)).toBe(36000);
    const row = await prisma.sessionNoShow.findFirst({ where: { tutorId: ctx.tutor.id } });
    expect(row.penaltyPaymentId).toBe(next.payment.id);
    expect(Number(row.penaltyAmount)).toBe(4500);
    const stats = await financialStats(ctx.tutor.id);
    expect(JSON.stringify(stats)).toContain('103500'); // 36 000 + 31 500 + 36 000
  });

  it('is already in what the tutor reads in Ingresos, without opening the home first', async () => {
    const ctx = await setup();
    await withPenalty(ctx);
    const next = await paidSession(ctx, { startedAgo: 2 * DAY });
    const read = async () => {
      const res = await getTutorPayments(new Request('http://localhost/api/payments/tutor/me', { headers: authHeaders(ctx.tutor) }));
      return (await res.json()).find((p) => p.id === next.payment.id);
    };

    // 45 000: 30 % for Calico instead of 20 %, and only once.
    expect(await read()).toMatchObject({ tutorOwed: 31500, noShowPenalty: true });
    expect(await read()).toMatchObject({ tutorOwed: 31500, noShowPenalty: true });
  });

  it('sends two penalties to two different sessions', async () => {
    const ctx = await setup();
    await withPenalty(ctx, 10 * DAY);
    await withPenalty(ctx, 9 * DAY);
    const a = await paidSession(ctx, { startedAgo: 5 * DAY });
    const b = await paidSession(ctx, { startedAgo: 4 * DAY });
    const c = await paidSession(ctx, { startedAgo: 3 * DAY });

    await settlePenalties({ tutorId: ctx.tutor.id });

    expect([await owed(a.payment.id), await owed(b.payment.id), await owed(c.payment.id)]).toEqual([31500, 31500, 36000]);
  });

  it('waits for a session that ended, is paid and is not in dispute', async () => {
    const ctx = await setup();
    await withPenalty(ctx);
    const toCome = await paidSession(ctx, { startedAgo: -2 * DAY });
    const unpaid = await paidSession(ctx, { startedAgo: 6 * DAY, payment: { status: 'pending' } });
    const disputed = await paidSession(ctx, { startedAgo: DAY });
    await report(disputed.session, ctx.student);

    expect(await settlePenalties({ tutorId: ctx.tutor.id })).toEqual({ applied: 0 });

    for (const p of [toCome, unpaid, disputed]) expect(await owed(p.payment.id)).toBe(36000);
  });

  it.each([
    ['is canceled', async (s) => cancelSession({ sessionId: s.id, reason: 'Se cancela por Calico', adminId: admin.id }), 36000],
    ['ends in a student no-show', async (s, ctx) => {
      await report(s, ctx.tutor);
      await decide(s, 'studentAbsent');
    }, 21374],
  ])('moves on to the next session when the one that carried it %s', async (_, end, expected) => {
    const ctx = await setup();
    await withPenalty(ctx);
    const first = await paidSession(ctx, { startedAgo: DAY });
    const second = await paidSession(ctx, { startedAgo: 5 * HOUR });
    await settlePenalties({ tutorId: ctx.tutor.id });
    expect(await owed(first.payment.id)).toBe(31500);

    await end(first.session, ctx);
    expect(Math.round(await owed(first.payment.id))).toBe(expected);

    await settlePenalties({ tutorId: ctx.tutor.id });
    expect(await owed(second.payment.id)).toBe(31500);
    expect(await prisma.sessionNoShow.count({ where: { tutorId: ctx.tutor.id, penaltyPaymentId: { not: null } } })).toBe(1);
  });
});
