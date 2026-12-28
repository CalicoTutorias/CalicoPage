/**
 * The figures of "Cómo voy", for a student and for a tutor. Pure: they come
 * from the sessions of "Mis sesiones", read with the same rule (sessionPhase).
 */

import { sessionPhase } from '@/app/components/SessionsPanel/classifySessions';
import { minutesBetween } from '@/shared/sessions/session-duration';
import { studentDidNotShow } from '@/shared/sessions/no-show';

/** The most sessions GET /api/sessions returns: from here on the figures cover only the latest ones. */
export const MAX_SESSIONS = 100;

const time = (value) => new Date(value).getTime();

/**
 * Somebody did not come at this time, or a report about it is waiting for an
 * answer. A session moved to another time keeps the report of the old one,
 * which does not count against the new.
 */
const wasMissed = (session) => studentDidNotShow(session) || Boolean(session.noShows?.some((n) => (
  n.status === 'Reported' || (n.status === 'Confirmed' && time(n.sessionStart) === time(session.startTimestamp))
)));

/** The session took place: it ended, nobody canceled it and everybody came. */
export const tookPlace = (session, now = new Date()) => sessionPhase(session, now) === 'ended' && !wasMissed(session);

/** @returns {{ sessions: number, minutes: number, courses: number, booked: boolean, capped: boolean }} */
export function progressOf(sessions, now = new Date()) {
  const taken = sessions.filter((session) => tookPlace(session, now));
  return {
    sessions: taken.length,
    minutes: taken.reduce((sum, s) => sum + minutesBetween(s.startTimestamp, s.endTimestamp), 0),
    courses: new Set(taken.map((s) => s.courseId ?? s.course?.id).filter(Boolean)).size,
    booked: sessions.some((s) => sessionPhase(s, now) !== 'canceled' && time(s.endTimestamp) > now.getTime()),
    capped: sessions.length >= MAX_SESSIONS,
  };
}
