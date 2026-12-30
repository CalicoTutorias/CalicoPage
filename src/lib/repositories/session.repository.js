/**
 * Session Repository
 * Handles database operations for tutoring sessions and participants (PostgreSQL via Prisma).
 *
 * Models: Session, SessionParticipant
 */

import prisma from '../prisma';
import { withCourseLabel, withCourseLabels } from './course-label';
import { retryOnConflict } from './serialization-retry';
import { releasePenalty } from './session-no-show.repository';
import { CANCELLATION_RULES, cancellationSplit, paidFromPackage, returnsHours } from '@/shared/sessions/cancellation';

// Standard includes for session queries
const SESSION_INCLUDE = {
  course: true,
  tutor: { select: { id: true, name: true, email: true, profilePictureUrl: true, verifiedUniversity: true } },
  // Oldest first: `participants[0]` is always whoever booked (the organiser
  // of a group session); guests follow in the order they accepted.
  participants: {
    include: {
      student: { select: { id: true, name: true, email: true, profilePictureUrl: true, verifiedUniversity: true } },
    },
    orderBy: { joinedAt: 'asc' },
  },
  // Only the figures both parties may see. Payout state/notes, the Wompi id
  // and the tutor payout base stay out — a session is read by the student AND
  // the tutor, and neither should see the other side's ledger.
  // `studentId` is who paid: in a group session, the only student who can
  // cancel it and who sees these figures (guests get them stripped —
  // session.service `hidePaymentFromGuests`).
  payments: {
    select: {
      id: true,
      studentId: true,
      amount: true,
      originalAmount: true,
      discountAmount: true,
      groupSurcharge: true,
      status: true,
      // What goes back to the student when it is canceled: both sides know the rule.
      refundStatus: true,
      refundAmount: true,
      createdAt: true,
      // Prepaid (`paidAt`): canceling returns hours, not money.
      package: { select: { paidAt: true, status: true, expiresAt: true } },
    },
  },
  // "No llegó" (plan F7-A): only what happened. The notes and who reported
  // stay out: both sides read this payload.
  noShows: { select: { status: true, absentParty: true, sessionStart: true } },
  // The session that replaced this one, when the tutor declined it.
  rebookedTo: { select: { id: true } },
};

// ===== SESSION CRUD =====

export async function findById(id) {
  return withCourseLabel(await prisma.session.findUnique({
    where: { id },
    include: {
      ...SESSION_INCLUDE,
      reviews: true,
    },
  }));
}

/**
 * Active session booked by a paid intent. session-checkout.service
 * (recordPaidSessionBooking) stamps its notes with
 * `Booked via payment intent <reference>`.
 */
export async function findSessionByIntentReference(reference) {
  if (!reference) return null;
  return withCourseLabel(await prisma.session.findFirst({
    where: {
      notes: `Booked via payment intent ${reference}`,
      status: { notIn: ['Canceled', 'Rejected'] },
    },
    include: {
      ...SESSION_INCLUDE,
      reviews: true,
    },
  }));
}

/**
 * First active (not Canceled/Rejected) session of `studentId` with `tutorId`
 * for `courseId` created after `createdAfter`, other than the one booked by
 * the intent `excludeIntentReference` itself (same notes stamp as
 * findSessionByIntentReference). Used by the payment sweeper to spot a lost
 * payment the team already fixed by hand with a session not linked to it.
 */
export async function findActiveSessionCreatedAfter({ studentId, tutorId, courseId, createdAfter, excludeIntentReference }) {
  return prisma.session.findFirst({
    where: {
      tutorId: String(tutorId),
      courseId: String(courseId),
      createdAt: { gt: createdAfter },
      status: { notIn: ['Canceled', 'Rejected'] },
      participants: { some: { studentId: String(studentId) } },
      OR: [{ notes: null }, { notes: { not: `Booked via payment intent ${excludeIntentReference}` } }],
    },
    select: { id: true, source: true, status: true, startTimestamp: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
}

export async function findByTutor(tutorId, limit = 50) {
  return withCourseLabels(await prisma.session.findMany({
    where: { tutorId },
    include: SESSION_INCLUDE,
    orderBy: { startTimestamp: 'desc' },
    take: limit,
  }));
}

export async function findByStudent(studentId, limit = 50) {
  return withCourseLabels(await prisma.session.findMany({
    where: {
      participants: { some: { studentId } },
    },
    include: {
      ...SESSION_INCLUDE,
      reviews: true,
      _count: { select: { materials: true } },
    },
    orderBy: { startTimestamp: 'desc' },
    take: limit,
  }));
}

export async function findByTutorAndStatus(tutorId, status, limit = 50) {
  return withCourseLabels(await prisma.session.findMany({
    where: { tutorId, status },
    include: SESSION_INCLUDE,
    orderBy: { startTimestamp: 'desc' },
    take: limit,
  }));
}

export async function findByStudentAndStatus(studentId, status, limit = 50) {
  return withCourseLabels(await prisma.session.findMany({
    where: {
      status,
      participants: { some: { studentId } },
    },
    include: SESSION_INCLUDE,
    orderBy: { startTimestamp: 'desc' },
    take: limit,
  }));
}

/**
 * Find sessions for a tutor within a time range (for conflict detection).
 */
export async function findByTutorInRange(tutorId, startTimestamp, endTimestamp) {
  return prisma.session.findMany({
    where: {
      tutorId,
      status: { notIn: ['Rejected', 'Canceled'] },
      startTimestamp: { lt: endTimestamp },
      endTimestamp: { gt: startTimestamp },
    },
    include: SESSION_INCLUDE,
  });
}

/**
 * Start and end of the active sessions of several tutors that overlap
 * [startTimestamp, endTimestamp): the same status rule as `findByTutorInRange`
 * and `sumTutorSessionMinutesOnDate`, so a course's joint availability hides
 * exactly what booking would refuse.
 *
 * @param {string[]} tutorIds
 * @returns {Promise<Array<{ tutorId: string, startTimestamp: Date, endTimestamp: Date }>>}
 */
export async function findActiveTimesByTutorsInRange(tutorIds, startTimestamp, endTimestamp) {
  if (!tutorIds?.length) return [];
  return prisma.session.findMany({
    where: {
      tutorId: { in: tutorIds },
      status: { notIn: ['Rejected', 'Canceled'] },
      startTimestamp: { lt: endTimestamp },
      endTimestamp: { gt: startTimestamp },
    },
    select: { tutorId: true, startTimestamp: true, endTimestamp: true },
  });
}

/**
 * Minutes of active sessions a tutor has starting in [dateStart, dateEnd)
 * (for the tutor's max hours per day).
 */
export async function sumTutorSessionMinutesOnDate(tutorId, dateStart, dateEnd) {
  const sessions = await prisma.session.findMany({
    where: {
      tutorId,
      status: { notIn: ['Rejected', 'Canceled'] },
      startTimestamp: { gte: dateStart, lt: dateEnd },
    },
    select: { startTimestamp: true, endTimestamp: true },
  });
  return sessions.reduce(
    (total, s) => total + Math.max(0, Math.round((s.endTimestamp - s.startTimestamp) / 60_000)),
    0,
  );
}

/**
 * Create a session with its first participant in a single serializable transaction.
 * The overlap check is performed inside the transaction to prevent race conditions
 * when two payments are processed concurrently for the same time slot.
 *
 * `withinTransaction(tx, sessionId)` writes whatever must exist together with the
 * session (the payment of a prepaid package): if it throws, nothing is created.
 *
 * When it loses a race with another booking of the tutor it runs again, and
 * then either books or finds the slot taken (SESSION_CONFLICT). The webhook and
 * confirm-payment race like this with the same payment. `withinTransaction` may
 * therefore run more than once: it must only write through `tx`.
 */
export async function createSessionWithParticipant(sessionData, studentId, bufferMinutes = 15, { withinTransaction } = {}) {
  const bufferMs = bufferMinutes * 60_000;
  const bufferedStart = new Date(sessionData.startTimestamp.getTime() - bufferMs);
  const bufferedEnd = new Date(sessionData.endTimestamp.getTime() + bufferMs);

  const sessionId = await retryOnConflict(() => prisma.$transaction(
    async (tx) => {
      // Atomic overlap check — prevents double-booking under concurrent load
      const overlapping = await tx.session.findMany({
        where: {
          tutorId: sessionData.tutorId,
          status: { notIn: ['Rejected', 'Canceled'] },
          startTimestamp: { lt: bufferedEnd },
          endTimestamp: { gt: bufferedStart },
        },
        select: { id: true },
      });

      if (overlapping.length > 0) {
        const err = new Error('El tutor ya tiene una sesión en ese horario (incluyendo tiempo de buffer)');
        err.code = 'SESSION_CONFLICT';
        throw err;
      }

      const session = await tx.session.create({
        data: {
          courseId: sessionData.courseId,
          tutorId: sessionData.tutorId,
          sessionType: sessionData.sessionType,
          maxCapacity: sessionData.maxCapacity || 1,
          startTimestamp: sessionData.startTimestamp,
          endTimestamp: sessionData.endTimestamp,
          status: sessionData.status || 'Pending',
          locationType: sessionData.locationType,
          notes: sessionData.notes || null,
          topicsToReview: sessionData.topicsToReview || null,
          source: sessionData.source || 'Platform',
          manualCreatedById: sessionData.manualCreatedById || null,
          confirmationRequestedAt: sessionData.confirmationRequestedAt || null,
          tutorResponseDeadline: sessionData.tutorResponseDeadline || null,
          rebookedFromId: sessionData.rebookedFromId || null,
        },
      });

      await tx.sessionParticipant.create({
        data: { sessionId: session.id, studentId },
      });

      // Increment tutor's session counter
      await tx.tutorProfile.update({
        where: { userId: sessionData.tutorId },
        data: { numSessions: { increment: 1 } },
      });

      await withinTransaction?.(tx, session.id);
      return session.id;
    },
    { isolationLevel: 'Serializable', timeout: 15000 },
  ));

  return withCourseLabel(await prisma.session.findUnique({
    where: { id: sessionId },
    include: { ...SESSION_INCLUDE, reviews: true },
  }));
}

// ===== MANUAL SESSIONS (admin) =====

// The admin contacts this student to collect the payment, so unlike the
// dashboard history this select does carry phone and email. Admin routes only.
const MANUAL_SESSION_SELECT = {
  id: true,
  status: true,
  startTimestamp: true,
  endTimestamp: true,
  googleMeetLink: true,
  course: { select: { id: true, code: true, name: true } },
  tutor: { select: { id: true, name: true } },
  participants: {
    select: {
      student: { select: { id: true, name: true, kind: true, email: true, phoneNumber: true, whatsappTag: true } },
    },
  },
  payments: {
    select: {
      id: true, amount: true, originalAmount: true, discountAmount: true, status: true,
      proofS3Key: true, proofUploadedAt: true, coupon: { select: { code: true } },
      package: { select: { id: true, committedMinutes: true, discountPercent: true } },
    },
  },
  _count: { select: { materials: true } },
};

const MANUAL_SESSION_WHERE = { source: 'ManualAdmin' };

/** One page of manual sessions, latest session date first. */
export async function findManualSessions({ limit = 20, offset = 0 } = {}) {
  const [rows, total] = await Promise.all([
    prisma.session.findMany({
      where: MANUAL_SESSION_WHERE,
      orderBy: [{ startTimestamp: 'desc' }, { id: 'asc' }],
      skip: offset,
      take: limit,
      select: MANUAL_SESSION_SELECT,
    }),
    prisma.session.count({ where: MANUAL_SESSION_WHERE }),
  ]);
  return { rows, total };
}

export async function findManualSessionById(id) {
  return withCourseLabel(await prisma.session.findFirst({
    where: { id, ...MANUAL_SESSION_WHERE },
    select: MANUAL_SESSION_SELECT,
  }));
}

/**
 * Accepted → Completed, only if the session is still Accepted. Answers whether
 * this call made the move, so two triggers at once (the student's review and
 * the daily job) cannot both run what follows a completion.
 */
export async function markCompletedIfAccepted(id) {
  const { count } = await prisma.session.updateMany({
    where: { id, status: 'Accepted' },
    data: { status: 'Completed' },
  });
  return count === 1;
}

/**
 * Accepted sessions that ended before `endedBefore`, for the daily job that
 * completes them. A manual session whose student payment is still pending is
 * left out: uploading the proof is what completes it (manual-session.service).
 * So is one with an open "No llegó" report: an admin decides it first.
 */
export async function findSessionsToAutoComplete({ endedBefore, limit = 200 }) {
  return prisma.session.findMany({
    where: {
      status: 'Accepted',
      endTimestamp: { lt: endedBefore },
      NOT: { source: 'ManualAdmin', payments: { some: { status: 'pending' } } },
      noShows: { none: { status: 'Reported' } },
    },
    select: {
      id: true,
      tutorId: true,
      endTimestamp: true,
      participants: { select: { student: { select: { kind: true } } } },
    },
    orderBy: { endTimestamp: 'asc' },
    take: limit,
  });
}

export async function updateSession(id, data) {
  return withCourseLabel(await prisma.session.update({
    where: { id },
    data,
    include: SESSION_INCLUDE,
  }));
}

// ===== TUTOR CONFIRMATION =====

/**
 * The tutor's answer to a paid booking: Pending → Accepted or Rejected, with
 * when, from where and why, plus the in-app `notifications`, in one transaction.
 * Guarded, so of two answers at once (double click, email and app) only one is
 * written. Declining also leaves what was charged waiting to go back to the
 * student (Dinero → Devoluciones) until they move it to another session; the
 * hours of a prepaid package return by themselves (prepaid-package.js).
 * An answer after the tutor's deadline is not written.
 *
 * @param {object} args
 * @param {'Accepted'|'Rejected'} args.status
 * @param {'Confirmed'|'Declined'} args.response
 * @param {'Email'|'App'} args.channel
 * @param {Array<object>} [args.notifications] rows for `notifications`
 * @returns {Promise<boolean>} false when it was no longer waiting for this tutor.
 */
export async function answerPending({ sessionId, tutorId, status, response, channel, reason = null, notifications = [], now = new Date() }) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.session.updateMany({
      where: {
        id: sessionId, tutorId, status: 'Pending', OR: [{ tutorResponseDeadline: null }, { tutorResponseDeadline: { gt: now } }],
      },
      data: {
        status, tutorResponse: response, tutorRespondedAt: now, tutorResponseChannel: channel, tutorResponseReason: reason,
      },
    });
    if (count !== 1) return false;

    if (status === 'Rejected') await leaveRefundDue(tx, sessionId);
    if (notifications.length > 0) await tx.notification.createMany({ data: notifications });
    return true;
  });
}

/** What was charged for a session its tutor will not give waits as a refund. */
async function leaveRefundDue(tx, sessionId) {
  await releasePenalty(tx, sessionId);
  const payments = await tx.payment.findMany({
    where: { sessionId, status: 'paid', refundStatus: 'None', amount: { gt: 0 } },
    select: { id: true, amount: true, package: { select: { paidAt: true, status: true } } },
  });
  for (const payment of payments) {
    if (returnsHours(payment)) continue;
    await tx.payment.update({
      where: { id: payment.id },
      data: { refundStatus: 'Pending', refundAmount: payment.amount },
    });
  }
}

// ----- The tutor did not answer (tutor-timeout.service) -----

const ids = (rows) => rows.map((row) => row.id);

/** Paid sessions whose tutor ran out of time, the most overdue first. */
export async function findOverdueIds({ now, limit }) {
  return ids(await prisma.session.findMany({
    where: { status: 'Pending', tutorResponseDeadline: { lte: now } },
    select: { id: true },
    orderBy: { tutorResponseDeadline: 'asc' },
    take: limit,
  }));
}

/**
 * Pending → Rejected with 'NoResponse', leaving the money as when the tutor
 * declines. Guarded, so an answer that got there first wins.
 * @returns {Promise<boolean>} false when it was answered, canceled or given more time meanwhile.
 */
export async function expirePending({ sessionId, now }) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.session.updateMany({
      where: { id: sessionId, status: 'Pending', tutorResponseDeadline: { lte: now } },
      data: { status: 'Rejected', tutorResponse: 'NoResponse' },
    });
    if (count !== 1) return false;
    await leaveRefundDue(tx, sessionId);
    return true;
  });
}

/** Unanswered, and the student neither booked it again nor went for the refund. */
const UNRESOLVED_TIMEOUT = {
  status: 'Rejected', tutorResponse: 'NoResponse', refundMethod: null, rebookedTo: null, payments: { none: { refundStatus: 'Refunded' } },
};

/** Those whose student has not been told yet, the soonest session first. */
export async function findTimeoutsToNotify({ limit }) {
  return ids(await prisma.session.findMany({
    where: { ...UNRESOLVED_TIMEOUT, timeoutNotifiedAt: null },
    select: { id: true },
    orderBy: { startTimestamp: 'asc' },
    take: limit,
  }));
}

/** Those already told, with the time still ahead and no reminder yet. */
export async function findTimeoutsToRemind({ now, limit }) {
  return ids(await prisma.session.findMany({
    where: { ...UNRESOLVED_TIMEOUT, timeoutNotifiedAt: { not: null }, reminder20mSentAt: null, startTimestamp: { gt: now } },
    select: { id: true },
    orderBy: { startTimestamp: 'asc' },
    take: limit,
  }));
}

/**
 * Takes the only notice of a timeout and writes the in-app part with it.
 * @returns {Promise<boolean>} false: another run took it, or the student already resolved it.
 */
export async function claimTimeoutNotice({ sessionId, outcome, rebookDeadlineAt, notifications, now }) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.session.updateMany({
      where: { ...UNRESOLVED_TIMEOUT, id: sessionId, timeoutNotifiedAt: null },
      data: { timeoutNotifiedAt: now, timeoutOutcome: outcome, rebookDeadlineAt },
    });
    if (count !== 1) return false;
    if (notifications.length > 0) await tx.notification.createMany({ data: notifications });
    return true;
  });
}

/** Takes the only 20-minute reminder. False as in claimTimeoutNotice. */
export async function claimReminder({ sessionId, now }) {
  const { count } = await prisma.session.updateMany({
    where: { ...UNRESOLVED_TIMEOUT, id: sessionId, reminder20mSentAt: null },
    data: { reminder20mSentAt: now },
  });
  return count === 1;
}

/** Longest chain of bookings again that is looked at. */
const MAX_REBOOK_CHAIN = 10;

/**
 * Tutors who already said no, or did not answer, for this very time: the one of
 * the session and those of the sessions it replaced.
 * @returns {Promise<Set<string>>}
 */
export async function findRefusedTutorIds({ tutorId, startTimestamp, rebookedFromId }) {
  const refused = new Set([tutorId]);
  let previousId = rebookedFromId;
  for (let i = 0; previousId && i < MAX_REBOOK_CHAIN; i += 1) {
    const previous = await prisma.session.findUnique({
      where: { id: previousId }, select: { tutorId: true, startTimestamp: true, rebookedFromId: true },
    });
    if (previous?.startTimestamp.getTime() === new Date(startTimestamp).getTime()) refused.add(previous.tutorId);
    previousId = previous?.rebookedFromId;
  }
  return refused;
}

/**
 * What moves to the new session when a declined one is booked again, inside the
 * transaction that creates it (`createSessionWithParticipant`): the payment with
 * its coupon, the rest of the group, the invitations and the student's files.
 * The declined session stays as history. Throws `REBOOK_NOT_AVAILABLE` when the
 * money already went another way (refund chosen or sent) or it was booked again.
 */
export async function moveBookingToSession(tx, { fromSessionId, toSessionId, toTutorId, organizerId }) {
  // Lock: choosing the refund and booking again both start from this row.
  const { count } = await tx.session.updateMany({
    where: { id: fromSessionId, status: 'Rejected', refundMethod: null },
    data: { status: 'Rejected' },
  });
  const payments = await tx.payment.findMany({ where: { sessionId: fromSessionId } });
  const movable = payments.length > 0 && payments.every((p) => (
    p.status === 'paid' && p.studentId === organizerId && p.refundStatus !== 'Refunded' && p.tutorPayoutStatus === 'pending' && !p.packageId
  ));
  if (count !== 1 || !movable) {
    throw Object.assign(new Error('Esta tutoría ya no se puede reagendar'), { code: 'REBOOK_NOT_AVAILABLE' });
  }

  await tx.payment.updateMany({
    where: { sessionId: fromSessionId },
    data: { sessionId: toSessionId, tutorId: toTutorId, refundStatus: 'None', refundAmount: null },
  });
  await tx.couponRedemption.updateMany({ where: { sessionId: fromSessionId }, data: { sessionId: toSessionId } });

  const [guests, attachments] = await Promise.all([
    tx.sessionParticipant.findMany({ where: { sessionId: fromSessionId, studentId: { not: organizerId } } }),
    tx.sessionAttachment.findMany({ where: { sessionId: fromSessionId } }),
  ]);
  if (guests.length > 0) {
    // After the organiser, who is always the first participant.
    const base = Date.now() + 1;
    await tx.sessionParticipant.createMany({
      data: guests.map((g, i) => ({ sessionId: toSessionId, studentId: g.studentId, joinedAt: new Date(base + i) })),
    });
  }
  if (attachments.length > 0) {
    await tx.sessionAttachment.createMany({
      data: attachments.map(({ s3Key, fileName, fileSize, mimeType, uploadedAt }) => ({
        sessionId: toSessionId, s3Key, fileName, fileSize, mimeType, uploadedAt,
      })),
    });
  }
  await tx.sessionInvitation.updateMany({ where: { sessionId: fromSessionId }, data: { sessionId: toSessionId } });
}

export async function deleteSession(id) {
  await prisma.session.delete({ where: { id } });
}

// ===== ADMIN: DETAIL & TUTOR REASSIGNMENT =====

/**
 * One session as the admin "Tutorías" detail shows it: people with contact,
 * the student's files (session_attachments), who was invited to a group session
 * and has not answered yet and, per payment, the price breakdown (base, group
 * surcharge, discount) plus what decides whether the tutor can still be swapped
 * (payout state, hours package).
 * Admin-only: callers never pass this to a student or a tutor.
 */
export async function findAdminDetailById(id) {
  return withCourseLabel(await prisma.session.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      source: true,
      sessionType: true,
      locationType: true,
      startTimestamp: true,
      endTimestamp: true,
      createdAt: true,
      notes: true,
      topicsToReview: true,
      googleCalendarEventId: true,
      googleMeetLink: true,
      cancelledAt: true,
      cancelledBy: true,
      cancellationReason: true,
      courseId: true,
      tutorId: true,
      course: { select: { id: true, code: true, name: true } },
      tutor: { select: { id: true, name: true, email: true, phoneNumber: true } },
      maxCapacity: true,
      participants: {
        select: { studentId: true, joinedAt: true, student: { select: { id: true, name: true, email: true, phoneNumber: true } } },
        orderBy: { joinedAt: 'asc' },
      },
      invitations: {
        where: { status: 'Pending' },
        select: { id: true, email: true },
        orderBy: { createdAt: 'asc' },
      },
      attachments: {
        select: { id: true, s3Key: true, fileName: true, fileSize: true, mimeType: true, uploadedAt: true },
        orderBy: { uploadedAt: 'asc' },
      },
      payments: {
        select: {
          id: true,
          status: true,
          studentId: true,
          amount: true,
          originalAmount: true,
          discountAmount: true,
          groupSurcharge: true,
          tutorPayoutBase: true,
          tutorPayoutAmount: true,
          tutorPayoutStatus: true,
          refundStatus: true,
          packageId: true,
          package: { select: { paidAt: true, status: true, amount: true } },
          couponId: true,
          wompiId: true,
        },
      },
      noShows: { select: { status: true } },
      _count: { select: { reviews: true, studentReviews: true } },
    },
  }));
}

/**
 * Moves a session and its payments from one tutor to another, atomically and
 * only from the state the service checked: the session still belongs to
 * `fromTutorId` and is Pending/Accepted, and no payment of it was paid out to
 * the tutor yet. Returns false (nothing written) when that state changed.
 * `confirmation`: the new tutor's time to answer (sessions/response-window.js).
 */
export async function reassignTutor({ sessionId, fromTutorId, toTutorId, confirmation }) {
  return prisma.$transaction(async (tx) => {
    const paidOut = await tx.payment.count({
      where: { sessionId, tutorPayoutStatus: { not: 'pending' } },
    });
    if (paidOut > 0) return false;

    const { count } = await tx.session.updateMany({
      where: { id: sessionId, tutorId: fromTutorId, status: { in: ['Pending', 'Accepted'] } },
      data: { tutorId: toTutorId },
    });
    if (count !== 1) return false;

    // Still waiting for an answer: now it is the new tutor who is asked.
    await tx.session.updateMany({
      where: { id: sessionId, status: 'Pending' },
      data: confirmation,
    });

    await tx.payment.updateMany({
      where: { sessionId, tutorId: fromTutorId },
      data: { tutorId: toTutorId },
    });
    return true;
  });
}

/** Ids of the tutor's Pending/Accepted sessions that start after `now`, soonest first. */
export async function findUpcomingActiveIdsByTutor(tutorId, now = new Date()) {
  const rows = await prisma.session.findMany({
    where: { tutorId, status: { in: ['Pending', 'Accepted'] }, startTimestamp: { gt: now } },
    select: { id: true },
    orderBy: { startTimestamp: 'asc' },
  });
  return rows.map((r) => r.id);
}

/**
 * Pending/Accepted → Canceled and, in the same transaction, what `rule`
 * (shared/sessions/cancellation.js) does to the money: each charged payment
 * waits in Dinero → Devoluciones with the exact amount to give back, and a late
 * cancellation leaves the tutor their part. Nothing is written when the session
 * is no longer active, moved to another time (`fromStart`: the rule depends on
 * it), has an open "No llegó" report or was already paid to the tutor.
 * @returns {Promise<boolean>} false when the session changed meanwhile.
 */
async function cancelActive({ sessionId, rule, data, fromStart = null }) {
  return prisma.$transaction(async (tx) => {
    const paidOut = await tx.payment.count({
      where: { sessionId, tutorPayoutStatus: { not: 'pending' } },
    });
    if (paidOut > 0) return false;

    const { count } = await tx.session.updateMany({
      where: {
        id: sessionId,
        status: { in: ['Pending', 'Accepted'] },
        noShows: { none: { status: 'Reported' } },
        ...(fromStart ? { startTimestamp: fromStart } : {}),
      },
      data: { ...data, status: 'Canceled', cancellationRule: rule },
    });
    if (count !== 1) return false;

    // First, so the tutor's part below is not mixed with a penalty.
    await releasePenalty(tx, sessionId);
    const payments = await tx.payment.findMany({
      where: { sessionId, status: 'paid' },
      select: {
        id: true, amount: true, tutorPayoutBase: true, refundStatus: true, package: { select: { paidAt: true, status: true } },
      },
    });
    for (const payment of payments) {
      // The canceled session already says whether the package gets its hours back
      // (prepaid-package.js → usesPackageHours); late, the tutor keeps full pay.
      if (returnsHours(payment) || (paidFromPackage(payment) && rule !== CANCELLATION_RULES.FULL)) continue;
      const { refund, tutor } = cancellationSplit(rule, payment);
      const refundDue = refund > 0 && payment.refundStatus === 'None';
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          ...(refundDue ? { refundStatus: 'Pending', refundAmount: refund } : {}),
          ...(rule === CANCELLATION_RULES.LATE ? { tutorPayoutAmount: tutor } : {}),
        },
      });
    }
    return true;
  });
}

/**
 * Admin cancellation: everything goes back to the student. `cancelledBy` is who
 * the cancellation is charged to: the admin by default, or the tutor when they
 * asked Calico to cancel (plan F9.1); the audit row keeps which admin did it.
 * @returns {Promise<boolean>} false when the session changed meanwhile.
 */
export async function cancelByAdmin({ sessionId, adminId, cancelledBy = adminId, reason, now = new Date() }) {
  return cancelActive({
    sessionId,
    rule: CANCELLATION_RULES.FULL,
    data: { cancelledAt: now, cancelledBy, cancellationReason: reason },
  });
}

/**
 * Cancellation by the tutor or the student who booked.
 * @returns {Promise<boolean>} false when the session changed meanwhile.
 */
export async function cancelByUser({
  sessionId, userId, rule, fromStart, reason, refundMethod = null, refundMethodDetails = null, now = new Date(),
}) {
  return cancelActive({
    sessionId,
    rule,
    fromStart,
    data: { cancelledAt: now, cancelledBy: userId, cancellationReason: reason, refundMethod, refundMethodDetails },
  });
}

/**
 * How the student wants the refund of a session the tutor or Calico canceled,
 * or that the tutor declined.
 * @returns {Promise<boolean>} false when it was already chosen, or booked again.
 */
export async function setRefundMethod(sessionId, { refundMethod, refundMethodDetails = null }) {
  const { count } = await prisma.session.updateMany({
    where: { id: sessionId, status: { in: ['Canceled', 'Rejected'] }, refundMethod: null, rebookedTo: null },
    data: { refundMethod, refundMethodDetails },
  });
  return count === 1;
}

/** The session's paid payments with what its cancellation left on them. */
export async function findPaidPayments(sessionId) {
  return prisma.payment.findMany({
    where: { sessionId, status: 'paid' },
    select: {
      id: true, amount: true, refundAmount: true, tutorPayoutAmount: true, package: { select: { paidAt: true, status: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Admin reschedule: moves a Pending/Accepted session to [toStart, toEnd),
 * guarded so it only happens while it is still active, still at `fromStart`
 * and no tutor payout has been made.
 * @returns {Promise<boolean>} false when the session changed meanwhile.
 */
export async function rescheduleByAdmin({ sessionId, fromStart, toStart, toEnd }) {
  return prisma.$transaction(async (tx) => {
    const paidOut = await tx.payment.count({
      where: { sessionId, tutorPayoutStatus: { not: 'pending' } },
    });
    if (paidOut > 0) return false;

    const { count } = await tx.session.updateMany({
      where: { id: sessionId, status: { in: ['Pending', 'Accepted'] }, startTimestamp: fromStart },
      data: { startTimestamp: toStart, endTimestamp: toEnd },
    });
    if (count === 1) await releasePenalty(tx, sessionId);
    return count === 1;
  });
}

/** Points the session at another Meet link (one shared with a back-to-back session). */
export async function updateMeetLink(sessionId, googleMeetLink) {
  await prisma.session.update({ where: { id: sessionId }, data: { googleMeetLink } });
}

/**
 * Other Pending/Accepted sessions of the same tutor with any of these students
 * that have not ended and own a Calendar event with a Meet: the ones whose
 * Meet a rescheduled session can share when they end up back to back.
 */
export async function findMeetSiblings({ sessionId, tutorId, studentIds, now = new Date() }) {
  if (!studentIds.length) return [];
  return prisma.session.findMany({
    where: {
      id: { not: sessionId },
      tutorId,
      status: { in: ['Pending', 'Accepted'] },
      endTimestamp: { gt: now },
      googleCalendarEventId: { not: null },
      googleMeetLink: { not: null },
      participants: { some: { studentId: { in: studentIds } } },
    },
    select: {
      id: true,
      startTimestamp: true,
      endTimestamp: true,
      googleMeetLink: true,
      googleCalendarEventId: true,
    },
    orderBy: { startTimestamp: 'asc' },
    take: 50,
  });
}

// ===== PARTICIPANTS =====

export async function addParticipant(sessionId, studentId) {
  return prisma.sessionParticipant.create({
    data: { sessionId, studentId },
    include: {
      student: { select: { id: true, name: true, email: true, profilePictureUrl: true, verifiedUniversity: true } },
    },
  });
}

export async function removeParticipant(sessionId, studentId) {
  await prisma.sessionParticipant.delete({
    where: { sessionId_studentId: { sessionId, studentId } },
  });
}

export async function countParticipants(sessionId) {
  return prisma.sessionParticipant.count({
    where: { sessionId },
  });
}

export async function isStudentInSession(sessionId, studentId) {
  const count = await prisma.sessionParticipant.count({
    where: { sessionId, studentId },
  });
  return count > 0;
}

/**
 * Aggregate stats for a student's dashboard.
 */
export async function getStudentStats(studentId) {
  const now = new Date();
  // Monday of the current week
  const dayOfWeek = now.getDay();
  const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(now.getDate() - daysFromMonday);

  const [sessionsThisWeek, totalCompleted, activeCourses] = await Promise.all([
    prisma.session.count({
      where: {
        status: { notIn: ['Rejected', 'Canceled'] },
        startTimestamp: { gte: weekStart },
        participants: { some: { studentId } },
      },
    }),
    prisma.session.count({
      where: {
        status: 'Completed',
        participants: { some: { studentId } },
      },
    }),
    prisma.session.groupBy({
      by: ['courseId'],
      where: {
        status: { notIn: ['Rejected', 'Canceled'] },
        participants: { some: { studentId } },
      },
    }),
  ]);

  const activeCoursesCount = activeCourses.length;

  return { sessionsThisWeek, totalCompleted, activeCoursesCount };
}
