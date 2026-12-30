/**
 * What follows when a tutor does not answer a paid session in time. A job runs
 * it every few minutes (POST /api/jobs/tutor-timeouts):
 *
 *   1. Expire   the session closes as 'Rejected' + 'NoResponse', kept as history.
 *               Nobody else is assigned: the student chooses.
 *   2. Notify   who can teach it at the same time (up to 3) and until when, or
 *               that nobody can: another time, or writing to Calico.
 *   3. Remind   once, 20 minutes before that limit, only if exactly one tutor is
 *               left and the student has not booked again.
 *
 * Students are only written to between 10 a. m. and 10 p. m. What falls outside
 * waits for the next run inside, and everything is looked up again then: tutors,
 * notice and whether the student already solved it. Each notice is claimed in
 * the database before it is sent, so two runs at once send it once.
 */

import * as Sentry from '@sentry/nextjs';
import * as sessionRepo from '../repositories/session.repository';
import * as emailService from './email.service';
import { tutorTimeoutNotifications } from './notification.service';
import { alternativeFacts, findSameTimeTutors, firstToClose } from './session-rebook.service';
import { moneyNote } from './tutor-confirmation.service';
import { appUrl, limitText, sessionEmailFacts } from './tutor-confirmation-request.service';
import { invalidateAllMetrics } from './admin-metrics.service';
import { MS_PER_MINUTE, isStudentHour, shownLimit } from '../sessions/response-window';
import { REBOOK_REMINDER_MINUTES, REBOOK_REMINDER_TOLERANCE_MINUTES } from '@/shared/config/tutor-response';
import { CALICO_WHATSAPP_NUMBER, buildWhatsAppLink } from '@/shared/config/support';
import { organizerIdOf } from '@/shared/sessions/group-session';

/** Sessions looked at per step and run; the rest wait for the next one. */
const BATCH = 50;
/** No new session is started past this, to answer well inside the route's 60 s. */
const BUDGET_MS = 40_000;

const minutesUntil = (limit, now) => (limit.getTime() - now.getTime()) / MS_PER_MINUTE;

/** Each one on its own: a failure is reported and tried again in the next run. */
async function forEachSession(sessionIds, step, work, outOfTime) {
  let done = 0;
  let failed = 0;
  for (const sessionId of sessionIds) {
    if (outOfTime()) break;
    try {
      if (await work(sessionId)) done += 1;
    } catch (err) {
      failed += 1;
      console.error(`[tutor-timeout] ${step} failed`, { sessionId, err: err?.message });
      Sentry.captureException(err, { tags: { domain: 'sessions', issue_type: `tutor_timeout_${step}` } });
    }
  }
  return { done, failed };
}

async function send(sessionId, student, kind, params) {
  try {
    await emailService.sendTutorConfirmationEmail(student, kind, params);
  } catch (err) {
    // Already claimed: sending it again could repeat it. The in-app notice is there.
    console.error('[tutor-timeout] Email failed', { sessionId, kind, err: err?.message });
    Sentry.captureException(err, { tags: { domain: 'sessions', issue_type: 'tutor_timeout_email' } });
  }
}

function emailParams(session, student, isOrganizer) {
  return {
    recipientName: student.name || 'estudiante',
    studentName: student.name || '',
    tutorName: session.tutor?.name || 'Tu tutor',
    ...sessionEmailFacts(session),
    money: moneyNote(session, isOrganizer),
    actionLink: appUrl(`/sessions/${encodeURIComponent(session.id)}/${isOrganizer ? 'reagendar' : 'detail'}`),
  };
}

/**
 * The tutors to tell the student about, and until when: the first of them to
 * close. One with too little time left to react is not offered.
 */
async function offerNow(session, now) {
  const tutors = (await findSameTimeTutors(session, now))
    .filter((tutor) => minutesUntil(shownLimit(tutor.closesAt), now) >= REBOOK_REMINDER_MINUTES);
  return { tutors, limit: tutors.length > 0 ? shownLimit(firstToClose(tutors)) : null };
}

async function notifyTimeout(sessionId, now) {
  const session = await sessionRepo.findById(sessionId);
  const organizerId = organizerIdOf(session);
  const { tutors, limit } = await offerNow(session, now);

  const claimed = await sessionRepo.claimTimeoutNotice({
    sessionId,
    outcome: tutors.length > 0 ? 'Alternatives' : 'NoAlternatives',
    rebookDeadlineAt: limit,
    notifications: tutorTimeoutNotifications(session, { organizerId, alternatives: tutors.length, until: limit }),
    now,
  });
  if (!claimed) return false;

  const students = session.participants.map((p) => p.student).filter((student) => student?.email);
  await Promise.all(students.map((student) => {
    const isOrganizer = student.id === organizerId;
    const params = emailParams(session, student, isOrganizer);
    if (isOrganizer && tutors.length > 0) {
      return send(sessionId, student, 'timeoutOptions', { ...params, alternatives: tutors.map(alternativeFacts), limit: limitText(limit) });
    }
    return send(sessionId, student, 'timeoutNone', {
      ...params,
      canAct: isOrganizer,
      whatsappLink: buildWhatsAppLink(
        CALICO_WHATSAPP_NUMBER,
        `Hola, Calico. Mi tutor no respondió y necesito ayuda para reagendar mi tutoría de ${params.courseName} del ${params.date}.`,
      ),
    });
  }));
  return true;
}

async function remind(sessionId, now) {
  const session = await sessionRepo.findById(sessionId);
  const tutors = await findSameTimeTutors(session, now);
  if (tutors.length !== 1) return false;

  const limit = shownLimit(firstToClose(tutors));
  const left = minutesUntil(limit, now);
  if (left > REBOOK_REMINDER_MINUTES || left < REBOOK_REMINDER_MINUTES - REBOOK_REMINDER_TOLERANCE_MINUTES) return false;

  const organizer = session.participants[0]?.student;
  if (!organizer?.email || !(await sessionRepo.claimReminder({ sessionId, now }))) return false;
  await send(sessionId, organizer, 'timeoutReminder', {
    ...emailParams(session, organizer, true),
    alternatives: tutors.map(alternativeFacts),
    limit: limitText(limit),
    minutesLeft: Math.max(1, Math.floor(left)),
  });
  return true;
}

/**
 * One run of the job.
 * @returns {Promise<{ expired: number, notified: number, reminded: number, failed: number, studentHours: boolean }>}
 *   `studentHours` false: only expired; the notices wait.
 */
export async function sweepTutorTimeouts({ now = new Date(), budgetMs = BUDGET_MS } = {}) {
  const startedAt = Date.now();
  const outOfTime = () => Date.now() - startedAt >= budgetMs;
  const studentHours = isStudentHour(now);

  const expired = await forEachSession(
    await sessionRepo.findOverdueIds({ now, limit: BATCH }), 'expire', (sessionId) => sessionRepo.expirePending({ sessionId, now }), outOfTime,
  );
  if (expired.done > 0) invalidateAllMetrics();

  const none = { done: 0, failed: 0 };
  // Reminders first: they have minutes, and a session told in this run gets no reminder in it.
  const reminded = studentHours
    ? await forEachSession(await sessionRepo.findTimeoutsToRemind({ now, limit: BATCH }), 'remind', (id) => remind(id, now), outOfTime)
    : none;
  const notified = studentHours
    ? await forEachSession(await sessionRepo.findTimeoutsToNotify({ limit: BATCH }), 'notify', (id) => notifyTimeout(id, now), outOfTime)
    : none;

  return {
    expired: expired.done,
    notified: notified.done,
    reminded: reminded.done,
    failed: expired.failed + notified.failed + reminded.failed,
    studentHours,
  };
}
