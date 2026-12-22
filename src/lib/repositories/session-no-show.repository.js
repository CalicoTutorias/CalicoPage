/**
 * No-shows ("No llegó", plan F7-A): the reports, what an admin decided and the
 * penalty of a tutor who did not come (`session_no_shows`).
 *
 * Everything that moves money or a session's status here is conditional and in
 * a transaction: a report is decided once, and nothing changes once the tutor
 * was paid for the session.
 */

import prisma from '../prisma';
import { NO_SHOW_PARTIES, penalizedTutorAmount } from '@/shared/sessions/no-show';
import { givenSessionWhere } from './payouts.repository';
import { COUNTED_SESSION_WHERE } from './metrics-exclusions';

const PERSON = { select: { id: true, name: true } };

/** The report of the session at its current time, or null. */
export async function findCurrent(sessionId, sessionStart) {
  return prisma.sessionNoShow.findUnique({
    where: { sessionId_sessionStart: { sessionId, sessionStart: new Date(sessionStart) } },
  });
}

/** The last time this session was moved because the tutor did not come, or null. */
export async function findLastReschedule(sessionId) {
  return prisma.sessionNoShow.findFirst({
    where: { sessionId, status: 'Confirmed', resolution: 'Reschedule' },
    orderBy: { decidedAt: 'desc' },
  });
}

/** Every report of a session, newest first, with who reported and decided (admin only). */
export async function listBySession(sessionId) {
  return prisma.sessionNoShow.findMany({
    where: { sessionId },
    include: { reportedBy: PERSON, decidedBy: PERSON },
    orderBy: { createdAt: 'desc' },
  });
}

export async function hasOpenReport(sessionId) {
  return (await prisma.sessionNoShow.count({ where: { sessionId, status: 'Reported' } })) > 0;
}

/** Whether a student already rated this session (it took place, then). */
export async function hasSubmittedReview(sessionId) {
  return (await prisma.review.count({ where: { sessionId, status: 'done' } })) > 0;
}

/** Whether the tutor already received the money of this session. */
export async function isTutorPaid(sessionId) {
  return (await prisma.payment.count({ where: { sessionId, tutorPayoutStatus: { not: 'pending' } } })) > 0;
}

/** @returns {Promise<object|null>} null when this session and time already has a report. */
export async function create({ sessionId, sessionStart, tutorId, absentParty, reportedById, note }) {
  try {
    return await prisma.sessionNoShow.create({
      data: { sessionId, sessionStart, tutorId, absentParty, reportedById, note },
    });
  } catch (err) {
    if (err?.code === 'P2002') return null;
    throw err;
  }
}

/** Reported → Dismissed. @returns {Promise<boolean>} false when it was already decided. */
export async function dismiss(id, { adminId, note, now }) {
  const { count } = await prisma.sessionNoShow.updateMany({
    where: { id, status: 'Reported' },
    data: { status: 'Dismissed', decidedAt: now, decidedById: adminId, decisionNote: note },
  });
  return count === 1;
}

/**
 * Takes a penalty off the payments of a session that will not be the one that
 * carries it, giving back what it had discounted. The penalty waits again for
 * the tutor's next session.
 */
export async function releasePenalty(tx, sessionId) {
  const rows = await tx.sessionNoShow.findMany({
    where: { penaltyPayment: { sessionId, tutorPayoutStatus: 'pending' } },
    select: { id: true, penaltyPaymentId: true, penaltyAmount: true },
  });
  for (const row of rows) {
    await tx.payment.update({
      where: { id: row.penaltyPaymentId },
      data: { tutorPayoutAmount: { increment: row.penaltyAmount ?? 0 } },
    });
    await tx.sessionNoShow.update({
      where: { id: row.id },
      data: { penaltyPaymentId: null, penaltyAmount: null },
    });
  }
}

async function claim(tx, id, data) {
  const { count } = await tx.sessionNoShow.updateMany({
    where: { id, status: 'Reported' },
    data: { status: 'Confirmed', ...data },
  });
  return count === 1;
}

const isPaidOut = async (tx, sessionId) => (
  (await tx.payment.count({ where: { sessionId, tutorPayoutStatus: { not: 'pending' } } })) > 0
);

/** Pending review prompts of a session nobody will rate. Submitted ones stay. */
async function deletePendingReviews(tx, sessionId) {
  await tx.review.deleteMany({ where: { sessionId, status: 'pending' } });
  await tx.studentReview.deleteMany({ where: { sessionId, status: 'pending' } });
}

/**
 * No student came: the session is over (`Completed`), nobody rates anybody and
 * each payment owes the tutor what `tutorAmountFor(payment)` says.
 * @returns {Promise<boolean>} false (nothing written) when the state changed meanwhile.
 */
export async function confirmStudentAbsent({ id, sessionId, adminId, note, now, tutorAmountFor }) {
  return prisma.$transaction(async (tx) => {
    if (await isPaidOut(tx, sessionId)) return false;
    if (!(await claim(tx, id, {
      absentParty: NO_SHOW_PARTIES.STUDENT, resolution: 'Split', decidedAt: now, decidedById: adminId, decisionNote: note,
    }))) return false;

    const { count } = await tx.session.updateMany({
      where: { id: sessionId, status: { in: ['Accepted', 'Completed'] } },
      data: { status: 'Completed' },
    });
    if (count !== 1) throw changed();

    await releasePenalty(tx, sessionId);
    const payments = await tx.payment.findMany({
      where: { sessionId }, include: { package: { select: { paidAt: true } } },
    });
    for (const payment of payments) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { tutorPayoutAmount: tutorAmountFor(payment) },
      });
    }
    await deletePendingReviews(tx, sessionId);
    return true;
  }).catch(falseWhenChanged);
}

/**
 * The tutor did not come: takes the report and leaves the session `Accepted`
 * again when the daily job had already completed it, so the admin cancellation
 * or reschedule that follows can run. If that step fails, `reopen` undoes it.
 * @returns {Promise<boolean>} false (nothing written) when the state changed meanwhile.
 */
export async function confirmTutorAbsent({ id, sessionId, resolution, adminId, note, now }) {
  return prisma.$transaction(async (tx) => {
    if (await isPaidOut(tx, sessionId)) return false;
    if (!(await claim(tx, id, {
      absentParty: NO_SHOW_PARTIES.TUTOR, resolution, decidedAt: now, decidedById: adminId, decisionNote: note,
    }))) return false;

    const session = await tx.session.findUnique({ where: { id: sessionId }, select: { status: true, tutorId: true } });
    if (session?.status === 'Completed') {
      await tx.session.update({ where: { id: sessionId }, data: { status: 'Accepted' } });
      // completeSession had credited it.
      const paid = await tx.payment.findFirst({ where: { sessionId, status: 'paid' }, select: { tutorPayoutBase: true } });
      if (paid) {
        await tx.tutorProfile.updateMany({
          where: { userId: session.tutorId },
          data: { totalEarning: { decrement: paid.tutorPayoutBase } },
        });
      }
    } else if (session?.status !== 'Accepted') {
      throw changed();
    }
    await deletePendingReviews(tx, sessionId);
    return true;
  }).catch(falseWhenChanged);
}

/** Confirmed → Reported: the cancellation or reschedule after it could not be done. */
export async function reopen(id, absentParty) {
  await prisma.sessionNoShow.update({
    where: { id },
    data: {
      status: 'Reported', absentParty, resolution: null, decidedAt: null, decidedById: null, decisionNote: null,
    },
  });
}

function changed() {
  const err = new Error('SESSION_CHANGED');
  err.code = 'SESSION_CHANGED';
  return err;
}

function falseWhenChanged(err) {
  if (err?.code === 'SESSION_CHANGED') return false;
  throw err;
}

// ─── Penalty: 30 % commission on the tutor's next session ───────────────

// Only when the student got the money back: moving the session has no penalty,
// and neither does returning its hours to a prepaid package.
const PENDING_PENALTY_WHERE = {
  status: 'Confirmed',
  absentParty: 'Tutor',
  resolution: 'Refund',
  penaltyPaymentId: null,
  NOT: { session: { payments: { some: { package: { paidAt: { not: null } }, refundStatus: 'None' } } } },
};

/** Tutors who still have to pay a penalty, oldest first. */
export async function listPendingPenalties({ tutorId = null } = {}) {
  return prisma.sessionNoShow.findMany({
    where: {
      ...PENDING_PENALTY_WHERE,
      ...(tutorId ? { tutorId } : {}),
      session: COUNTED_SESSION_WHERE,
    },
    select: {
      id: true,
      tutorId: true,
      sessionStart: true,
      decidedAt: true,
      tutor: { select: { id: true, name: true, email: true } },
      session: { select: { id: true, course: { select: { code: true, name: true } } } },
    },
    orderBy: { decidedAt: 'asc' },
  });
}

/**
 * Charges one penalty to the first session the tutor gave after the decision
 * (one that started later, already ended, is paid by the student and not yet
 * transferred), if there is one. One payment carries one penalty at most.
 * @returns {Promise<{ paymentId: string, penaltyAmount: number }|null>}
 */
export async function applyPenalty({ id, tutorId, decidedAt }, now = new Date()) {
  try {
    return await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findFirst({
        where: {
          tutorId,
          status: 'paid',
          tutorPayoutStatus: 'pending',
          refundStatus: 'None',
          tutorPayoutBase: { gt: 0 },
          noShowPenalty: { is: null },
          session: {
            AND: [
              givenSessionWhere(now),
              { startTimestamp: { gt: decidedAt } },
              { noShows: { none: { status: 'Confirmed', absentParty: 'Student' } } },
            ],
          },
        },
        orderBy: [{ session: { startTimestamp: 'asc' } }, { id: 'asc' }],
        select: { id: true, tutorPayoutBase: true, tutorPayoutAmount: true, groupSurcharge: true },
      });
      if (!payment) return null;

      const before = Number(payment.tutorPayoutAmount);
      const after = Math.min(before, penalizedTutorAmount({
        tutorPayoutBase: payment.tutorPayoutBase, groupSurcharge: payment.groupSurcharge,
      }));
      const penaltyAmount = Math.round((before - after) * 100) / 100;

      const taken = await tx.sessionNoShow.updateMany({
        where: { id, ...PENDING_PENALTY_WHERE },
        data: { penaltyPaymentId: payment.id, penaltyAmount },
      });
      if (taken.count !== 1) return null;
      const { count } = await tx.payment.updateMany({
        where: { id: payment.id, tutorPayoutStatus: 'pending', tutorPayoutAmount: payment.tutorPayoutAmount },
        data: { tutorPayoutAmount: after },
      });
      if (count !== 1) throw changed();
      return { paymentId: payment.id, penaltyAmount };
    });
  } catch (err) {
    // Another request charged it (or that payment) first: nothing left to do now.
    if (err?.code === 'SESSION_CHANGED' || err?.code === 'P2002') return null;
    throw err;
  }
}
