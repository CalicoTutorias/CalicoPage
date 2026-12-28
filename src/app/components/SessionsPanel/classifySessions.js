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
 * A session in progress stays in "today" until it ends — even past midnight —
 * so its Meet link is one click away while it is happening.
 */

const CLOSED = new Set(['Canceled', 'Rejected']);
const JOIN_EARLY_MS = 15 * 60_000;

const time = (value) => new Date(value).getTime();

function startOfDay(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function classifySessions(sessions, now = new Date()) {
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

    if (!closed && ((start >= todayStart && start < tomorrowStart) || inProgressSinceEarlierDay)) today.push(session);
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

/**
 * A student still has to rate this session: it is over, it took place and
 * their review is not done. Reviewing it completes the session and unlocks its
 * material, so the panel points it out.
 */
export function needsStudentReview(session, studentId, now = new Date()) {
  if (!studentId || CLOSED.has(session.status)) return false;
  if (now.getTime() < time(session.endTimestamp)) return false;
  return !(session.reviews ?? []).some((r) => r.studentId === studentId && r.status === 'done');
}
