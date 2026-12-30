/**
 * Cancellation of a session by the tutor or by the student who booked it. How
 * much time is left decides what goes back to the student and whether the tutor
 * gets a part: shared/sessions/cancellation.js, applied here and never taken
 * from the request. The refund itself is sent by hand from Dinero → Devoluciones.
 * A session booked on a prepaid package gives hours back instead of money.
 *
 * Calico's own cancellations live in admin-session-detail.service.
 */

import * as sessionRepo from '../repositories/session.repository';
import * as calicoCalendar from './calico-calendar.service';
import * as emailService from './email.service';
import * as notificationService from './notification.service';
import { scopeSessionForStudent } from './session.service';
import { hideOtherEmails } from './session-privacy';
import { organizerIdOf } from '@/shared/sessions/group-session';
import { tutorDidNotAnswer } from '@/shared/sessions/tutor-confirmation';
import {
  CANCELLATION_RULES, cancellationRuleFor, needsRefundMethod, refundPercentOf, returnsHours, sessionRefund,
} from '@/shared/sessions/cancellation';

export const REFUND_METHODS = Object.freeze(['llave', 'nequi', 'use_future_session']);
export const CANCEL_REASON_MAX = 1000;

const ERRORS = Object.freeze({
  NOT_FOUND: [404, 'No encontramos esta tutoría'],
  FORBIDDEN: [403, 'Solo el tutor o quien agendó puede cancelar esta tutoría'],
  GUEST_CANNOT_CANCEL: [403, 'Solo quien agendó la tutoría puede cancelarla. Puedes salir de ella.'],
  INVALID_STATUS: [400, 'Esta tutoría ya no se puede cancelar'],
  CANCELLATION_DEADLINE_PASSED: [400, 'Ya pasó el tiempo para cancelar esta tutoría'],
  NO_SHOW_OPEN: [409, 'Esta tutoría tiene un reporte de inasistencia en revisión'],
  REASON_REQUIRED: [400, 'Falta el motivo de la cancelación'],
  REFUND_METHOD_REQUIRED: [400, 'Falta cómo quieres recibir la devolución'],
  REFUND_DETAILS_REQUIRED: [400, 'Falta tu llave'],
  REFUND_CHANGED: [409, 'El valor de la devolución cambió'],
  HOURS_NOT_RETURNED: [409, 'Ya falta menos de 1 hora: las horas no vuelven al paquete'],
  SESSION_CHANGED: [409, 'La tutoría cambió mientras la cancelabas'],
});

/** @returns {{ status: number, message: string }|null} null when `err` is not one of ours. */
export function cancellationErrorOf(err) {
  const known = ERRORS[err?.code];
  return known ? { status: known[0], message: known[1] } : null;
}

function cancellationError(code, extra = {}) {
  return Object.assign(new Error(ERRORS[code][1]), { code, ...extra });
}

function readRefundMethod({ refundMethod, refundMethodDetails }) {
  if (!REFUND_METHODS.includes(refundMethod)) throw cancellationError('REFUND_METHOD_REQUIRED');
  const details = refundMethodDetails?.trim() || null;
  if (refundMethod === 'llave' && !details) throw cancellationError('REFUND_DETAILS_REQUIRED');
  return { refundMethod, refundMethodDetails: details };
}

/** What was charged, what goes back and what the tutor gets, as written on the payments. */
async function settlementOf(sessionId, rule) {
  const payments = await sessionRepo.findPaidPayments(sessionId);
  const sum = (pick) => payments.reduce((acc, p) => acc + pick(p), 0);
  const fromPackage = payments.some(returnsHours);
  return {
    paymentId: payments[0]?.id ?? null,
    charged: sum((p) => Number(p.amount)),
    refund: sum((p) => Number(p.refundAmount ?? (returnsHours(p) ? 0 : p.amount))),
    fromPackage,
    hoursReturned: fromPackage && rule !== CANCELLATION_RULES.LATE,
    tutor: rule === CANCELLATION_RULES.LATE ? sum((p) => Number(p.tutorPayoutAmount)) : 0,
  };
}

/** Best effort: the cancellation is already done and none of these can undo it. */
async function quietly(what, sessionId, task) {
  try {
    await task();
  } catch (err) {
    console.error(`[session-cancellation] ${what} failed`, { sessionId, err: err?.message });
  }
}

async function tellEveryone({ session, userId, reason, method, settlement }) {
  const students = (session.participants ?? []).map((p) => p.student);
  const [organizer, ...guests] = students;
  const emails = [
    // Guests paid nothing, so theirs carries no refund.
    ...guests.filter((g) => g?.email).map((g) => emailService.sendSessionCancellationToStudent(g.email, g.name, session, reason, null, null)),
    ...(organizer?.email ? [emailService.sendSessionCancellationToStudent(
      organizer.email, organizer.name, session, reason,
      method?.refundMethod ?? null, method?.refundMethodDetails ?? null, settlement.refund,
    )] : []),
    ...(session.tutor?.email ? [emailService.sendSessionCancellationToTutor(session.tutor.email, session.tutor.name, session, reason)] : []),
    // After a tutor cancellation Calico hears it when the student chooses how
    // to get the money back (chooseRefundMethod).
    ...(userId !== session.tutorId ? [emailCalico({ session, reason, method, settlement })] : []),
  ];
  await quietly('Notification', session.id, () => (
    notificationService.notifySessionCancelled(session, userId, {
      tutorShare: settlement.tutor, hoursReturned: settlement.hoursReturned,
    })
  ));
  for (const sent of await Promise.allSettled(emails)) {
    if (sent.status === 'rejected') console.error('[session-cancellation] Email failed', { sessionId: session.id, err: sent.reason?.message });
  }
}

function emailCalico({ session, reason, method, settlement }) {
  return emailService.sendSessionCancellationToAdmin(
    session, reason, settlement.paymentId ? { id: settlement.paymentId } : null, Math.round(settlement.charged),
    method?.refundMethod ?? null, method?.refundMethodDetails ?? null, settlement.refund,
  );
}

/** `fromPackage`: nothing was charged for this session; `hoursReturned` says if the package got its hours back. */
const refundOf = (settlement, rule, method) => ({
  fromPackage: settlement.fromPackage,
  hoursReturned: settlement.hoursReturned,
  original: settlement.charged,
  amount: settlement.refund,
  percent: settlement.fromPackage ? 0 : rule ? refundPercentOf(rule) : 100,
  method: method?.refundMethod ?? null,
});

/**
 * Cancels the session. A student with something to get back says how they want it.
 *
 * @param {object} args
 * @param {number|null} [args.expectedRefund] what the screen promised the
 *   student; when the hour passed meanwhile and it is less now, nothing is
 *   canceled and REFUND_CHANGED carries the new `refund`.
 * @param {boolean} [args.expectHoursReturned] the same for a prepaid package: the
 *   screen said its hours come back. HOURS_NOT_RETURNED when they no longer do.
 * @returns {Promise<{ session: object, refund: object, waitingForRefund: boolean }>}
 */
export async function cancel({
  sessionId, userId, reason, refundMethod, refundMethodDetails, expectedRefund = null, expectHoursReturned = false, now = new Date(),
}) {
  const session = await loadSession(sessionId);
  const role = roleOf(session, userId);
  if (['Canceled', 'Rejected'].includes(session.status) && role === 'student' && needsRefundMethod(session)) {
    return chooseRefundMethod({ session, userId, refundMethod, refundMethodDetails });
  }
  if (!['Pending', 'Accepted'].includes(session.status)) throw cancellationError('INVALID_STATUS');
  if (session.noShows?.some((n) => n.status === 'Reported')) throw cancellationError('NO_SHOW_OPEN');

  const rule = cancellationRuleFor({ role, startTimestamp: session.startTimestamp }, now);
  if (!rule) throw cancellationError('CANCELLATION_DEADLINE_PASSED');
  const text = reason?.trim().slice(0, CANCEL_REASON_MAX);
  if (!text) throw cancellationError('REASON_REQUIRED');

  if (expectHoursReturned && rule === CANCELLATION_RULES.LATE && session.payments?.some(returnsHours)) {
    throw cancellationError('HOURS_NOT_RETURNED');
  }

  const promised = sessionRefund(rule, session.payments);
  let method = null;
  if (role === 'student' && promised > 0) {
    method = readRefundMethod({ refundMethod, refundMethodDetails });
    if (expectedRefund != null && promised < expectedRefund) throw cancellationError('REFUND_CHANGED', { refund: promised });
  }

  const canceled = await sessionRepo.cancelByUser({
    sessionId, userId, rule, fromStart: session.startTimestamp, reason: text, now, ...(method ?? {}),
  });
  if (!canceled) throw cancellationError('SESSION_CHANGED');

  const [updated, settlement] = await Promise.all([sessionRepo.findById(sessionId), settlementOf(sessionId, rule)]);
  if (session.googleCalendarEventId) {
    await quietly('Calendar event delete', sessionId, () => calicoCalendar.cancelTutoringSessionEvent(session.googleCalendarEventId));
  }
  await tellEveryone({ session: updated, userId, reason: text, method, settlement });

  return {
    session: role === 'student' ? scopeSessionForStudent(updated, userId) : hideOtherEmails(updated, userId),
    refund: refundOf(settlement, rule, method),
    waitingForRefund: role === 'tutor' && settlement.refund > 0,
  };
}

function refundReason(session) {
  if (tutorDidNotAnswer(session)) return 'El tutor no respondió a tiempo';
  if (session.status !== 'Rejected') return session.cancellationReason;
  return `El tutor no pudo dar la tutoría${session.tutorResponseReason ? `: ${session.tutorResponseReason}` : ''}`;
}

/** The tutor or Calico canceled, or the tutor declined: the student who booked says how they want the money back. */
async function chooseRefundMethod({ session, userId, refundMethod, refundMethodDetails }) {
  const method = readRefundMethod({ refundMethod, refundMethodDetails });
  if (!(await sessionRepo.setRefundMethod(session.id, method))) throw cancellationError('SESSION_CHANGED');
  const [updated, settlement] = await Promise.all([
    sessionRepo.findById(session.id), settlementOf(session.id, session.cancellationRule),
  ]);
  await quietly('Email', session.id, () => emailCalico({ session: updated, reason: refundReason(updated), method, settlement }));
  return {
    session: scopeSessionForStudent(updated, userId),
    refund: refundOf(settlement, session.cancellationRule, method),
    waitingForRefund: false,
  };
}

async function loadSession(sessionId) {
  const session = await sessionRepo.findById(sessionId);
  if (!session) throw cancellationError('NOT_FOUND');
  return session;
}

function roleOf(session, userId) {
  if (session.tutorId === userId) return 'tutor';
  if (organizerIdOf(session) === userId) return 'student';
  throw cancellationError(session.participants?.some((p) => p.studentId === userId) ? 'GUEST_CANNOT_CANCEL' : 'FORBIDDEN');
}
