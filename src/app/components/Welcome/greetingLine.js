import { sessionPhase } from '../SessionsPanel/classifySessions';

const time = (value) => new Date(value).getTime();

const byStart = (a, b) => time(a.startTimestamp) - time(b.startTimestamp);

/** Sessions still to come or in progress, requests included, the nearest first. */
export function openSessions(sessions, now = new Date()) {
  return (sessions ?? [])
    .filter((s) => ['Pending', 'Accepted'].includes(s?.status) && time(s.endTimestamp) > now.getTime())
    .sort(byStart);
}

/**
 * The useful line under "Hola, …": the session in progress, the next one, the
 * requests a tutor has not answered or, with nothing booked, what to do.
 * @returns {{ key: string, session?: object, count?: number }} the text key in
 *   `welcome.line` and what fills it
 */
export function greetingLine(sessions, { isTutor, now = new Date() }) {
  const open = openSessions(sessions, now);
  const next = open.find((s) => s.status === 'Accepted');
  if (next) return { key: sessionPhase(next, now) === 'live' ? 'live' : 'next', session: next };
  if (open.length === 0) return { key: isTutor ? 'emptyTutor' : 'emptyStudent' };
  if (isTutor) return { key: open.length === 1 ? 'oneRequest' : 'requests', count: open.length };
  return { key: 'waiting', session: open[0] };
}
