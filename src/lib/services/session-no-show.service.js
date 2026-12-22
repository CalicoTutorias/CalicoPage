/**
 * "No llegó" (plan F7-A). Whoever came reports that the other side did not, and
 * an admin decides. The rule and its amounts are in shared/sessions/no-show.js.
 *
 * Report: the tutor (no student came; in a group, nobody) or the student who
 * booked (the tutor did not come), from 15 minutes after the start until 48
 * hours after the end. While it is open the tutor's payout and the automatic
 * completion are frozen (payouts.repository, session.repository).
 *
 * Decision (`outcome`), blocked once the tutor was paid for the session:
 *   (a session booked on a prepaid package: see shared/sessions/no-show.js)
 *   studentAbsent    nothing is refunded; the tutor gets half after Wompi, the
 *                    session is Completed and nobody is asked for a review
 *   tutorRefund      canceled and charged to the tutor; a paid one lands in
 *                    Dinero → Devoluciones. Penalty on their next session
 *   tutorReschedule  same session and payment at a new time. No penalty
 *   dismiss          the session took place: everything goes on as usual
 */

import * as sessionRepo from '../repositories/session.repository';
import * as noShowRepo from '../repositories/session-no-show.repository';
import * as detailService from './admin-session-detail.service';
import * as notificationService from './notification.service';
import * as auditService from './admin-audit.service';
import { invalidateAllMetrics } from './admin-metrics.service';
import { paidFromPackage, returnsHours } from '@/shared/sessions/cancellation';
import { organizerIdOf } from '@/shared/sessions/group-session';
import {
  NO_SHOW_NOTE_MAX, NO_SHOW_OUTCOMES, NO_SHOW_PARTIES, noShowWindow, noShowWindowState, studentAbsentTutorAmount,
} from '@/shared/sessions/no-show';

const { ADMIN_ACTIONS } = auditService;

/** Code → HTTP status. Codes of the admin cancel/reschedule are in the route's own map. */
export const NO_SHOW_ERROR_STATUS = Object.freeze({
  SESSION_NOT_FOUND: 404,
  FORBIDDEN: 403,
  GUEST_CANNOT_REPORT: 403,
  NOTE_TOO_LONG: 400,
  TOO_EARLY: 409,
  WINDOW_CLOSED: 409,
  SESSION_NOT_REPORTABLE: 409,
  SESSION_REVIEWED: 409,
  TUTOR_ALREADY_PAID: 409,
  ALREADY_REPORTED: 409,
});

function noShowError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

/** 'tutor' | 'organizer' | 'guest'; throws for anyone else. */
function roleOf(session, userId) {
  if (session.tutorId === userId) return 'tutor';
  if (organizerIdOf(session) === userId) return 'organizer';
  if (session.participants?.some((p) => p.studentId === userId)) return 'guest';
  throw noShowError('FORBIDDEN');
}

const absentPartyFor = (role) => (role === 'tutor' ? NO_SHOW_PARTIES.STUDENT : NO_SHOW_PARTIES.TUTOR);

async function loadSession(sessionId) {
  const session = await sessionRepo.findById(sessionId);
  if (!session) throw noShowError('SESSION_NOT_FOUND');
  return session;
}

/** Why this session cannot be reported now, or null when it can. */
async function reportBlocker(session, role, now) {
  if (role === 'guest') return 'GUEST_CANNOT_REPORT';
  if (!['Accepted', 'Completed'].includes(session.status)) return 'SESSION_NOT_REPORTABLE';
  const state = noShowWindowState(session, now);
  if (state === 'early') return 'TOO_EARLY';
  if (state === 'closed') return 'WINDOW_CLOSED';
  if (await noShowRepo.findCurrent(session.id, session.startTimestamp)) return 'ALREADY_REPORTED';
  if (await noShowRepo.hasSubmittedReview(session.id)) return 'SESSION_REVIEWED';
  if (await noShowRepo.isTutorPaid(session.id)) return 'TUTOR_ALREADY_PAID';
  return null;
}

/** What tutor and students see of a report: never the notes of either side. */
function toPublicReport(row, userId) {
  if (!row) return null;
  return {
    id: row.id,
    absentParty: row.absentParty,
    status: row.status,
    resolution: row.resolution,
    mine: row.reportedById === userId,
    createdAt: row.createdAt,
  };
}

/**
 * The report tutor and students see: the one of the session's current time or,
 * when the session was moved because the tutor did not come, that decision
 * until the new time starts. A canceled session only shows the report that
 * canceled it.
 */
async function visibleReport(session, now) {
  const current = await noShowRepo.findCurrent(session.id, session.startTimestamp);
  if (session.status === 'Canceled') return current?.resolution === 'Refund' ? current : null;
  if (current || now >= new Date(session.startTimestamp)) return current;
  return noShowRepo.findLastReschedule(session.id);
}

/** The session's report and whether the caller can make one (and from when). */
export async function getForSession({ sessionId, userId, now = new Date() }) {
  const session = await loadSession(sessionId);
  const role = roleOf(session, userId);
  const report = await visibleReport(session, now);
  const blocker = await reportBlocker(session, role, now);
  return {
    role,
    report: toPublicReport(report, userId),
    canReport: blocker === null,
    // Booked on a prepaid package: what is decided moves an hour, not money.
    fromPackage: Boolean(session.payments?.some(paidFromPackage)),
    // Only while waiting makes the button appear on its own.
    opensAt: blocker === 'TOO_EARLY' ? noShowWindow(session).from : null,
  };
}

export async function report({ sessionId, userId, note = null, now = new Date() }) {
  const text = note?.trim() || null;
  if (text && text.length > NO_SHOW_NOTE_MAX) throw noShowError('NOTE_TOO_LONG');
  const session = await loadSession(sessionId);
  const role = roleOf(session, userId);
  const blocker = await reportBlocker(session, role, now);
  if (blocker) throw noShowError(blocker);

  const absentParty = absentPartyFor(role);
  const row = await noShowRepo.create({
    sessionId,
    sessionStart: session.startTimestamp,
    tutorId: session.tutorId,
    absentParty,
    reportedById: userId,
    note: text,
  });
  if (!row) throw noShowError('ALREADY_REPORTED');

  await notificationService.notifyNoShowReported({
    session,
    userId: absentParty === NO_SHOW_PARTIES.TUTOR ? session.tutorId : organizerIdOf(session),
    absentParty,
  });
  return { report: toPublicReport(row, userId) };
}

const REFUND_REASON = 'El tutor no llegó a la tutoría.';

/**
 * An admin decides the open report of a session.
 *
 * @param {object} args
 * @param {'studentAbsent'|'tutorRefund'|'tutorReschedule'|'dismiss'} args.outcome
 *   may contradict the report: the admin has heard both sides.
 * @param {Date|string|null} [args.startTimestamp] new time, for tutorReschedule
 * @returns {Promise<object>} the session detail plus what the cancellation or
 *   reschedule reported (calendar, emails, refundPending)
 */
export async function decide({
  sessionId, outcome, startTimestamp = null, note = null, adminId, request = null, now = new Date(),
}) {
  if (!NO_SHOW_OUTCOMES.includes(outcome)) throw noShowError('INVALID_OUTCOME');
  if (outcome === 'tutorReschedule' && !startTimestamp) throw noShowError('START_REQUIRED');
  const session = await loadSession(sessionId);
  const open = (await noShowRepo.listBySession(sessionId)).find((r) => r.status === 'Reported');
  if (!open) throw noShowError('NO_OPEN_REPORT');
  if (outcome !== 'dismiss' && await noShowRepo.isTutorPaid(sessionId)) throw noShowError('TUTOR_ALREADY_PAID');

  const decision = { adminId, note: note?.trim() || null, now };
  let result = {};

  if (outcome === 'dismiss') {
    if (!(await noShowRepo.dismiss(open.id, decision))) throw noShowError('SESSION_CHANGED');
  } else if (outcome === 'studentAbsent') {
    const done = await noShowRepo.confirmStudentAbsent({
      id: open.id,
      sessionId,
      ...decision,
      tutorAmountFor: studentAbsentTutorAmount,
    });
    if (!done) throw noShowError('SESSION_CHANGED');
  } else {
    const claimed = await noShowRepo.confirmTutorAbsent({
      id: open.id, sessionId, resolution: outcome === 'tutorRefund' ? 'Refund' : 'Reschedule', ...decision,
    });
    if (!claimed) throw noShowError('SESSION_CHANGED');
    try {
      result = outcome === 'tutorRefund'
        ? await detailService.cancelSession({
          sessionId, reason: REFUND_REASON, adminId, request, now, requestedBy: 'tutor', trigger: 'TUTOR_NO_SHOW', notifyInApp: false,
        })
        : await detailService.rescheduleSession({ sessionId, startTimestamp, adminId, request, now });
    } catch (err) {
      // Nothing was canceled or moved: the report waits for another decision.
      await noShowRepo.reopen(open.id, open.absentParty);
      throw err;
    }
  }

  invalidateAllMetrics();
  await auditService.logAction({
    adminId,
    action: ADMIN_ACTIONS.SESSION_NO_SHOW_DECIDE,
    targetType: 'Session',
    targetId: sessionId,
    payload: {
      noShowId: open.id,
      outcome,
      reportedAbsent: open.absentParty,
      reportedById: open.reportedById,
      tutorId: session.tutorId,
      note: decision.note,
      ...(outcome === 'tutorReschedule' ? { startTimestamp: new Date(startTimestamp).toISOString() } : {}),
    },
    request,
  });
  await notificationService.notifyNoShowDecided({
    session, organizerId: organizerIdOf(session), outcome, startTimestamp,
    fromPackage: Boolean(session.payments?.some(outcome === 'tutorRefund' ? returnsHours : paidFromPackage)),
  });

  return { ...result, session: await detailService.getSessionDetail(sessionId, now) };
}
