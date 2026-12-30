/**
 * The tutor's answer to a paid session (Pending → Accepted | Rejected), from the
 * email (signed link) or from the app. One path for every kind of session.
 *
 *  - Only one answer counts. The write is guarded by the state, so a double
 *    click or two devices at once cannot answer twice nor send two emails: the
 *    late one gets the state the session is in.
 *  - Confirming creates the calendar event with its Meet and tells every
 *    student that the session is scheduled and confirmed.
 *  - Declining keeps the session as history ('Rejected') and tells the student
 *    who else can give it at the same time, or to look for another one
 *    (session-rebook.service).
 *  - What was paid is not charged again if the student books it again; until
 *    then it waits as a refund due. Hours of a prepaid package go back to it.
 */

import { waitUntil } from '@vercel/functions';
import * as sessionRepo from '../repositories/session.repository';
import * as sessionService from './session.service';
import * as emailService from './email.service';
import * as notificationService from './notification.service';
import * as sessionRebookService from './session-rebook.service';
import { appUrl, sessionEmailFacts } from './tutor-confirmation-request.service';
import { readSessionResponseToken } from '../auth/session-response-token';
import { isGroupSession, organizerIdOf } from '@/shared/sessions/group-session';
import { returnsHours } from '@/shared/sessions/cancellation';
import { TUTOR_ANSWERS, TUTOR_REASON_MAX, isResponseOverdue, tutorDidNotAnswer } from '@/shared/sessions/tutor-confirmation';

const OUTCOMES = {
  [TUTOR_ANSWERS.CONFIRM]: { status: 'Accepted', response: 'Confirmed' },
  [TUTOR_ANSWERS.DECLINE]: { status: 'Rejected', response: 'Declined' },
};

const ERRORS = Object.freeze({
  NOT_FOUND: [404, 'No encontramos esta tutoría'],
  FORBIDDEN: [403, 'Solo el tutor de esta tutoría puede responder'],
  INVALID_ANSWER: [400, 'Falta decir si confirmas o deniegas la tutoría'],
  ALREADY_ANSWERED: [409, 'Esta tutoría ya no está esperando tu respuesta'],
  RESPONSE_EXPIRED: [409, 'Se acabó el tiempo para responder esta tutoría'],
  SESSION_STARTED: [409, 'La hora de esta tutoría ya pasó: ya no se puede confirmar'],
});

const fail = (code, extra = {}) => Object.assign(new Error(ERRORS[code][1]), { code, ...extra });

/** @returns {{ status: number, message: string }|null} null when `err` is not one of ours. */
export function tutorConfirmationErrorOf(err) {
  const known = ERRORS[err?.code];
  return known ? { status: known[0], message: known[1] } : null;
}

function keepAlive(promise) {
  waitUntil(promise.catch((err) => console.error('[tutor-confirmation] Background work failed', err?.message)));
}

/** Whether the session already has this answer: a repeated press, not a contradiction. */
const alreadyHas = (session, answer) => (
  answer === TUTOR_ANSWERS.CONFIRM ? ['Accepted', 'Completed'].includes(session.status) : session.status === 'Rejected'
);

/**
 * @param {object} args
 * @param {'confirm'|'decline'} args.answer
 * @param {'Email'|'App'} args.channel
 * @param {string|null} [args.reason] why the tutor cannot; the student reads it
 * @returns {Promise<{ session: object, changed: boolean }>} `changed` false: it already had this answer.
 * @throws NOT_FOUND | FORBIDDEN | INVALID_ANSWER | SESSION_STARTED | RESPONSE_EXPIRED | ALREADY_ANSWERED (with `status`)
 */
export async function answer({ sessionId, tutorId, answer: given, channel, reason = null, now = new Date() }) {
  const outcome = OUTCOMES[given];
  if (!outcome) throw fail('INVALID_ANSWER');
  const session = await sessionRepo.findById(sessionId);
  if (!session) throw fail('NOT_FOUND');
  if (session.tutorId !== tutorId) throw fail('FORBIDDEN');

  if (session.status !== 'Pending') return settled(session, given);
  if (isResponseOverdue(session, now)) throw fail('RESPONSE_EXPIRED');
  const confirmed = given === TUTOR_ANSWERS.CONFIRM;
  if (confirmed && new Date(session.startTimestamp) <= now) throw fail('SESSION_STARTED');

  const text = confirmed ? null : String(reason ?? '').trim().slice(0, TUTOR_REASON_MAX) || null;
  const won = await sessionRepo.answerPending({
    sessionId,
    tutorId,
    ...outcome,
    channel,
    reason: text,
    now,
    notifications: notificationService.tutorAnswerNotifications(session, {
      confirmed, tutorName: session.tutor?.name || 'Tu tutor', organizerId: organizerIdOf(session),
    }),
  });
  if (!won) {
    const current = await sessionRepo.findById(sessionId);
    if (current?.tutorId !== tutorId) throw fail('FORBIDDEN');
    return settled(current, given);
  }

  if (confirmed) {
    await sessionService.syncCalendarCreate({ ...session, status: outcome.status }, session.tutor); // never throws
  }
  const updated = await sessionRepo.findById(sessionId);
  keepAlive(confirmed ? emailConfirmed(updated) : emailDeclined(updated));
  return { session: updated, changed: true };
}

function settled(session, given) {
  if (tutorDidNotAnswer(session) || session.status === 'Pending') throw fail('RESPONSE_EXPIRED');
  if (alreadyHas(session, given)) return { session, changed: false };
  throw fail('ALREADY_ANSWERED', { status: session.status });
}

// ===== EMAILS (after the answer is written: none of them can undo it) =====

async function sendAll(sessionId, sends) {
  for (const sent of await Promise.allSettled(sends)) {
    if (sent.status === 'rejected') console.error('[tutor-confirmation] Email failed', { sessionId, err: sent.reason?.message });
  }
}

const studentsOf = (session) => (session.participants ?? []).map((p) => p.student).filter((s) => s?.email);

async function emailConfirmed(session) {
  const { tutor } = session;
  const organizer = session.participants?.[0]?.student;
  const facts = sessionEmailFacts(session);
  await sendAll(session.id, [
    ...studentsOf(session).map((student) => emailService.sendTutorConfirmationEmail(student, 'confirmed', {
      recipientName: student.name || 'estudiante',
      studentName: student.name || '',
      tutorName: tutor?.name || 'Tu tutor',
      ...facts,
      meetLink: session.googleMeetLink || '',
      sessionLink: appUrl(`/sessions/${encodeURIComponent(session.id)}/detail`),
    })),
    // The tutor's receipt, with the Meet link.
    ...(tutor?.email ? [emailService.sendSessionConfirmedEmail(tutor.email, {
      recipientName: tutor.name || '', ...sessionService.sessionConfirmedEmailParams(session, tutor, organizer),
    })] : []),
  ]);
}

/** What the student has to know about what they paid. */
export function moneyNote(session, isOrganizer) {
  if (!isOrganizer) return isGroupSession(session) ? 'Quien agendó la tutoría puede reagendarla para el grupo. Te avisaremos cuando haya un nuevo horario.' : '';
  if (session.payments?.some(returnsHours)) return 'Las horas ya volvieron a tu paquete: puedes agendar otra tutoría cuando quieras.';
  if (!session.payments?.some((p) => p.status === 'paid' && Number(p.amount) > 0)) return '';
  return 'Tu pago sigue a salvo: puedes usarlo para reagendar o pedir la devolución completa.';
}

async function emailDeclined(session) {
  const organizerId = organizerIdOf(session);
  const alternatives = (await sessionRebookService.tutorsAtSameTime(session)).map(sessionRebookService.alternativeFacts);
  const facts = sessionEmailFacts(session);
  await sendAll(session.id, studentsOf(session).map((student) => {
    const isOrganizer = student.id === organizerId;
    const path = isOrganizer ? 'reagendar' : 'detail';
    return emailService.sendTutorConfirmationEmail(student, 'declined', {
      recipientName: student.name || 'estudiante',
      studentName: student.name || '',
      tutorName: session.tutor?.name || 'Tu tutor',
      ...facts,
      reason: session.tutorResponseReason || '',
      alternatives,
      money: moneyNote(session, isOrganizer),
      canAct: isOrganizer,
      actionLink: appUrl(`/sessions/${encodeURIComponent(session.id)}/${path}`),
    });
  }));
}

// ===== THE LINK OF THE EMAIL (no login: the signed link is the credential) =====

/**
 * What the response page shows. `state`:
 *   pending     waiting for the answer
 *   confirmed / declined   already answered
 *   canceled    somebody canceled it
 *   expired     the time to answer ran out
 *   reassigned  Calico gave it to another tutor (shows nothing else)
 */
function toView(session, { tutorId, expired }, now) {
  if (session.tutorId !== tutorId) return { state: 'reassigned' };
  const late = expired || isResponseOverdue(session, now) || new Date(session.startTimestamp) <= now;
  const state = tutorDidNotAnswer(session) ? 'expired' : {
    Accepted: 'confirmed', Completed: 'confirmed', Rejected: 'declined', Canceled: 'canceled',
  }[session.status] ?? (late ? 'expired' : 'pending');
  return {
    state,
    sessionId: session.id,
    course: { name: session.course?.name ?? null, code: session.course?.code ?? null },
    studentName: session.participants?.[0]?.student?.name ?? null,
    isGroup: isGroupSession(session),
    maxCapacity: session.maxCapacity,
    startTimestamp: session.startTimestamp,
    endTimestamp: session.endTimestamp,
    locationType: session.locationType,
    topicsToReview: session.topicsToReview ?? null,
    respondedAt: session.tutorRespondedAt ?? null,
    respondBy: session.tutorResponseDeadline ?? null,
  };
}

async function loadByToken(token) {
  const link = readSessionResponseToken(token);
  const session = link ? await sessionRepo.findById(link.sessionId) : null;
  if (!session) throw fail('NOT_FOUND');
  return { link, session };
}

/** Reads only: this is what a mail client that visits the link reaches. */
export async function previewByToken(token, now = new Date()) {
  const { link, session } = await loadByToken(token);
  return toView(session, link, now);
}

/**
 * Answers from the email. An expired link, or one of a session that already has
 * another state, changes nothing and says how the session is.
 * @returns {Promise<{ view: object, changed: boolean }>}
 */
export async function answerByToken(token, { answer: given, reason }, now = new Date()) {
  if (!OUTCOMES[given]) throw fail('INVALID_ANSWER');
  const { link, session } = await loadByToken(token);
  const view = toView(session, link, now);
  if (view.state !== 'pending') return { view, changed: false };
  try {
    const result = await answer({ ...link, answer: given, reason, channel: 'Email', now });
    return { view: toView(result.session, link, now), changed: result.changed };
  } catch (err) {
    if (!['ALREADY_ANSWERED', 'SESSION_STARTED', 'RESPONSE_EXPIRED', 'FORBIDDEN'].includes(err?.code)) throw err;
    return { view: await previewByToken(token, now), changed: false };
  }
}
