/**
 * Sorts the sessions of a tutor or a student into the three tabs of their home
 * (SessionsPanel), by the browser's local day:
 *   today    — every session that starts today, plus one that started on an
 *              earlier day and is still in progress (crosses midnight),
 *              canceled ones aside, earliest first
 *   upcoming — Pending/Accepted sessions from tomorrow on, earliest first
 *   history  — earlier sessions that already ended, plus any canceled or
 *              rejected one, latest first
 *
 * One the tutor declined, or did not answer in time, and this student still has to book again (canRebook)
 * stays in "today" or "upcoming" until they do, even once its time has passed.
 *
 * A session in progress stays in "today" until it ends — even past midnight —
 * so its Meet link is one click away while it is happening.
 */

import { needsRefundMethod } from '@/shared/sessions/cancellation';
import { studentDidNotShow } from '@/shared/sessions/no-show';
import { canRebook, isResponseOverdue } from '@/shared/sessions/tutor-confirmation';

const CLOSED = new Set(['Canceled', 'Rejected']);
const JOIN_EARLY_MS = 15 * 60_000;

const time = (value) => new Date(value).getTime();

function startOfDay(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function classifySessions(sessions, now = new Date(), userId = null) {
  const nowMs = now.getTime();
  const todayStart = startOfDay(now);
  const tomorrowStart = todayStart + 24 * 60 * 60_000;
  const today = [];
  const upcoming = [];
  const history = [];

  for (const session of sessions ?? []) {
    if (!session?.startTimestamp) continue;
    const start = time(session.startTimestamp);
    const closed = CLOSED.has(session.status);
    const inProgressSinceEarlierDay = start < todayStart && nowMs < time(session.endTimestamp);

    if (canRebook(session, userId)) (start < tomorrowStart ? today : upcoming).push(session);
    else if (!closed && ((start >= todayStart && start < tomorrowStart) || inProgressSinceEarlierDay)) today.push(session);
    else if (!closed && start >= tomorrowStart && ['Pending', 'Accepted'].includes(session.status)) upcoming.push(session);
    else if (closed || start < todayStart) history.push(session);
  }

  const asc = (a, b) => time(a.startTimestamp) - time(b.startTimestamp);
  today.sort(asc);
  upcoming.sort(asc);
  history.sort((a, b) => asc(b, a));
  return { today, upcoming, history };
}

/**
 * Where a session stands right now, for its badge:
 * 'live' | 'ended' | 'pending' | 'canceled' | 'scheduled'.
 */
export function sessionPhase(session, now = new Date()) {
  if (CLOSED.has(session.status)) return 'canceled';
  if (session.status === 'Pending') return 'pending';
  const t = now.getTime();
  if (t >= time(session.endTimestamp)) return 'ended';
  if (t >= time(session.startTimestamp)) return 'live';
  return 'scheduled';
}

/** The StatusBadge of each phase, and of each stored status where the phase is not known. */
export const PHASE_BADGE = { live: 'live', ended: 'completed', pending: 'pending', canceled: 'canceled', scheduled: 'confirmed' };
export const STATUS_BADGE = {
  Pending: 'pending', Accepted: 'confirmed', Rejected: 'canceled', Canceled: 'canceled', Completed: 'completed',
};

/** The Meet button shows from 15 minutes before the start until the end. */
export function canJoinNow(session, now = new Date()) {
  if (!session.googleMeetLink || session.status !== 'Accepted') return false;
  const t = now.getTime();
  return t >= time(session.startTimestamp) - JOIN_EARLY_MS && t < time(session.endTimestamp);
}

/** The tab of "Mis sesiones" a session belongs to: 'upcoming' | 'past' | 'canceled'. */
export function sessionTab(session, now = new Date(), userId = null) {
  if (canRebook(session, userId)) return 'upcoming';
  const phase = sessionPhase(session, now);
  if (phase === 'canceled') return 'canceled';
  const over = session.status === 'Completed' || now.getTime() >= time(session.endTimestamp);
  return over ? 'past' : 'upcoming';
}

/**
 * Over, and nothing says that somebody did not come: the server refuses the
 * reviews of a session with a no-show reported or confirmed on the student.
 */
export function canReviewSession(session, now = new Date()) {
  if (CLOSED.has(session.status) || now.getTime() < time(session.endTimestamp)) return false;
  return !session.noShows?.some((n) => n.status === 'Reported') && !studentDidNotShow(session);
}

/** The review this student already left, if any. */
export const reviewOf = (session, studentId) => (
  (session.reviews ?? []).find((r) => r.studentId === studentId && r.status === 'done') ?? null
);

/**
 * A student still has to rate this session. Reviewing it completes the session
 * and unlocks its material.
 */
export function needsStudentReview(session, studentId, now = new Date()) {
  return Boolean(studentId) && canReviewSession(session, now) && !reviewOf(session, studentId);
}

/**
 * The one action a session shows on its card, the most pressing first:
 *   student: 'rebook' | 'refund' | 'join' | 'reschedule' | 'rate' | null
 *   tutor:   'answer' | 'join' | 'reschedule' | 'detail'
 * Everything else is in the detail. `answersChange`: somebody proposed another
 * time and waits for this user's answer.
 */
export function sessionAction(session, { role, userId, answersChange = false, now = new Date() }) {
  if (role === 'tutor') {
    if (session.status === 'Pending' && now.getTime() < time(session.startTimestamp) && !isResponseOverdue(session, now)) return 'answer';
    if (canJoinNow(session, now)) return 'join';
    return answersChange ? 'reschedule' : 'detail';
  }
  if (canRebook(session, userId)) return 'rebook';
  if (needsRefundMethod(session) && session.isOrganizer !== false) return 'refund';
  if (canJoinNow(session, now)) return 'join';
  if (answersChange) return 'reschedule';
  return needsStudentReview(session, userId, now) ? 'rate' : null;
}
