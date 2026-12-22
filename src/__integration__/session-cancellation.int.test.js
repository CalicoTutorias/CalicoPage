/**
 * Cancellations (plan F7) against a real Postgres: what each one leaves on the
 * payment, in Devoluciones, in the tutor's payouts and in the profit.
 */
import prisma from '@/lib/prisma';
import { create as createPayment } from '@/lib/repositories/payment.repository';
import { findManualAwaitingProof, findPayments, markPayoutsAsPaid } from '@/lib/repositories/payouts.repository';
import { canceledSessionPayments, pendingSessionRefunds, sessionRefundQueue } from '@/lib/repositories/finance.repository';
import { financialStats } from '@/lib/repositories/admin-users.repository';
import * as sessionRepo from '@/lib/repositories/session.repository';
import { cancel } from '@/lib/services/session-cancellation.service';
import { cancelSession as cancelAsAdmin } from '@/lib/services/admin-session-detail.service';
import { getTutorDashboardStats } from '@/lib/services/tutor-dashboard.service';
import { settlePenalties } from '@/lib/services/no-show-penalty.service';
import { createCourse, createSession, createUser } from './helpers/factory';

jest.mock('@/lib/services/calico-calendar.service');
jest.mock('@/lib/services/email.service');

const HOUR = 3_600_000;
const ANSWER = { reason: 'Cambio de planes', refundMethod: 'nequi' };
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

async function booked(ctx, hoursLeft, payment = {}) {
  const session = await createSession({ ...ctx, start: new Date(Date.now() + hoursLeft * HOUR) });
  const row = await createPayment({
    sessionId: session.id, studentId: ctx.student.id, tutorId: ctx.tutor.id,
    amount: 45000, status: 'paid', wompiId: `tx-${session.id}`, ...payment,
  });
  return { session, paymentId: row.id };
}

const paymentOf = async (id) => {
  const p = await prisma.payment.findUnique({ where: { id } });
  return { refundStatus: p.refundStatus, refund: p.refundAmount == null ? null : Number(p.refundAmount), tutor: Number(p.tutorPayoutAmount) };
};
const ruleOf = async (id) => (await prisma.session.findUnique({ where: { id } })).cancellationRule;
const payable = async (tutorId) => (await findPayments({ limit: 100 })).items.filter((p) => p.tutor.id === tutorId).map((p) => p.id);
const queued = async (paymentId) => (await sessionRefundQueue({ limit: 500 })).pending.find((p) => p.id === paymentId);
const yesterday = () => new Date(Date.now() - 24 * HOUR);
const tomorrow = () => new Date(Date.now() + 24 * HOUR);

it('student in time: 95 % waits in Devoluciones and the tutor is owed nothing', async () => {
  const ctx = await setup();
  const { session, paymentId } = await booked(ctx, 2);
  const before = await pendingSessionRefunds();
  const range = { from: yesterday(), to: tomorrow() };
  const inProfit = (await canceledSessionPayments(range)).length;

  await cancel({ sessionId: session.id, userId: ctx.student.id, ...ANSWER });

  expect(await ruleOf(session.id)).toBe('Early');
  expect(await paymentOf(paymentId)).toMatchObject({ refundStatus: 'Pending', refund: 42750 });
  expect(Number((await queued(paymentId)).refundAmount)).toBe(42750);
  expect(await pendingSessionRefunds()).toBe(before + 42750);
  expect(await payable(ctx.tutor.id)).toEqual([]);
  const rows = await canceledSessionPayments(range);
  expect(rows).toHaveLength(inProfit + 1);
  expect(rows).toContainEqual({ amount: 45000, viaWompi: true, refund: 42750, tutor: 0 });
});

it.each([
  ['full price', {}, 20250, 18000],
  ['coupon Calico absorbs', { amount: 40500, originalAmount: 45000, discountAmount: 4500, tutorPayoutBase: 45000 }, 18225, 18000],
  ['shared coupon', { amount: 36000, originalAmount: 45000, discountAmount: 9000, tutorPayoutBase: 36000 }, 16200, 14400],
  ['100 % coupon', { amount: 0, originalAmount: 45000, discountAmount: 45000, tutorPayoutBase: 45000, wompiId: null }, null, 18000],
])('student at the last hour, %s: the tutor gets their part right away, everywhere', async (_, payment, refund, tutor) => {
  const ctx = await setup();
  const { session, paymentId } = await booked(ctx, 0.5, payment);

  await cancel({ sessionId: session.id, userId: ctx.student.id, ...ANSWER });

  expect(await ruleOf(session.id)).toBe('Late');
  expect(await paymentOf(paymentId)).toEqual({ refundStatus: refund ? 'Pending' : 'None', refund, tutor });
  expect(await payable(ctx.tutor.id)).toEqual([paymentId]);
  expect((await getTutorDashboardStats(ctx.tutor.id)).totalEarnings).toBe(tutor);
  expect((await financialStats(ctx.tutor.id))).toEqual(expect.objectContaining({}));
  expect((await financialStats(ctx.tutor.id)).earnedPending.stored).toBe(tutor);
  expect(Boolean(await queued(paymentId))).toBe(Boolean(refund));

  expect((await markPayoutsAsPaid([paymentId], { adminId: admin.id })).count).toBe(1);
  expect(await payable(ctx.tutor.id)).toEqual([]);
});

it('tutor or Calico: everything goes back', async () => {
  const ctx = await setup();
  const byTutor = await booked(ctx, 7);
  const byCalico = await booked(ctx, 0.5);

  await cancel({ sessionId: byTutor.session.id, userId: ctx.tutor.id, reason: 'Me enfermé' });
  await cancelAsAdmin({ sessionId: byCalico.session.id, reason: 'Se cancela por Calico', adminId: admin.id });

  for (const { session, paymentId } of [byTutor, byCalico]) {
    expect(await ruleOf(session.id)).toBe('Full');
    expect(await paymentOf(paymentId)).toMatchObject({ refundStatus: 'Pending', refund: 45000 });
  }
  expect(await payable(ctx.tutor.id)).toEqual([]);

  // Then the student says how, once.
  const say = () => cancel({ sessionId: byTutor.session.id, userId: ctx.student.id, refundMethod: 'llave', refundMethodDetails: '@laura' });
  expect((await say()).refund).toMatchObject({ amount: 45000, percent: 100, method: 'llave' });
  await expect(say()).rejects.toMatchObject({ code: 'INVALID_STATUS' });
});

it('a manual session nobody paid leaves nothing to give back nor to pay', async () => {
  const ctx = await setup();
  const { session, paymentId } = await booked(ctx, 0.5, { status: 'pending', wompiId: null });
  await prisma.session.update({ where: { id: session.id }, data: { source: 'ManualAdmin' } });

  await cancel({ sessionId: session.id, userId: ctx.student.id, reason: 'Ya no la necesito' });

  expect(await paymentOf(paymentId)).toEqual({ refundStatus: 'None', refund: null, tutor: 36000 });
  expect(await payable(ctx.tutor.id)).toEqual([]);
  expect((await findManualAwaitingProof()).map((p) => p.id)).not.toContain(paymentId);
});

it('happens once when it is sent twice at the same time', async () => {
  const ctx = await setup();
  const { session, paymentId } = await booked(ctx, 2);
  const results = await Promise.allSettled([1, 2].map(() => cancel({ sessionId: session.id, userId: ctx.student.id, ...ANSWER })));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await paymentOf(paymentId)).toMatchObject({ refundStatus: 'Pending', refund: 42750 });
});

it('writes nothing when the session moved, or its tutor was already paid', async () => {
  const ctx = await setup();
  const moved = await booked(ctx, 2);
  const args = { sessionId: moved.session.id, userId: ctx.student.id, rule: 'Early', reason: 'x' };
  expect(await sessionRepo.cancelByUser({ ...args, fromStart: new Date() })).toBe(false);
  await prisma.payment.update({ where: { id: moved.paymentId }, data: { tutorPayoutStatus: 'paid' } });
  expect(await sessionRepo.cancelByUser({ ...args, fromStart: moved.session.startTimestamp })).toBe(false);
  expect(await ruleOf(moved.session.id)).toBeNull();
});

it('a session canceled before this rule owes the tutor nothing and is refunded whole', async () => {
  const ctx = await setup();
  const { session, paymentId } = await booked(ctx, 0.5);
  await prisma.session.update({ where: { id: session.id }, data: { status: 'Canceled', cancelledBy: ctx.student.id, cancelledAt: new Date() } });
  expect(await payable(ctx.tutor.id)).toEqual([]);
  expect((await queued(paymentId)).refundAmount).toBeNull();
});

it('a no-show penalty waits for a session the tutor really gives', async () => {
  const ctx = await setup();
  const missed = await booked(ctx, -48);
  await prisma.sessionNoShow.create({
    data: {
      sessionId: missed.session.id, sessionStart: missed.session.startTimestamp, tutorId: ctx.tutor.id, absentParty: 'Tutor',
      reportedById: ctx.student.id, status: 'Confirmed', resolution: 'Refund', decidedById: admin.id, decidedAt: yesterday(),
    },
  });
  await prisma.session.update({ where: { id: missed.session.id }, data: { status: 'Canceled' } });
  const free = await booked(ctx, 0.5, { amount: 0, originalAmount: 45000, discountAmount: 45000, tutorPayoutBase: 45000, wompiId: null });
  await cancel({ sessionId: free.session.id, userId: ctx.student.id, reason: 'x' });

  await settlePenalties({ tutorId: ctx.tutor.id });

  expect((await paymentOf(free.paymentId)).tutor).toBe(18000);
});
