/**
 * The clock of a paid session waiting for its tutor. Pure: every function gets
 * its instants.
 *
 *   tutorResponseDeadline   until when the tutor can answer
 *   isStudentHour           whether a student can be written to now
 *   shownLimit              a limit as it is told to a student: never at night
 */

import {
  STUDENT_NOTIFY_END_HOUR, STUDENT_NOTIFY_START_HOUR, STUDENT_NOTIFY_TIMEZONE, TUTOR_RESPONSE_WINDOW_MINUTES,
} from '@/shared/config/tutor-response';
import { getTimeZoneOffsetMs, getZonedDateParts, zonedWallTimeToTimestamp } from '../availability/zoned-time';

export const MS_PER_MINUTE = 60_000;

/** What a new request to a tutor writes on the session. It never outlives the start of the session. */
export function confirmationWindow(startTimestamp, now = new Date()) {
  const limit = now.getTime() + TUTOR_RESPONSE_WINDOW_MINUTES * MS_PER_MINUTE;
  return {
    confirmationRequestedAt: now,
    tutorResponseDeadline: new Date(Math.min(limit, new Date(startTimestamp).getTime())),
  };
}

const localHour = (date) => (
  new Date(date.getTime() + getTimeZoneOffsetMs(date, STUDENT_NOTIFY_TIMEZONE)).getUTCHours()
);

export function isStudentHour(now) {
  const hour = localHour(now);
  return hour >= STUDENT_NOTIFY_START_HOUR && hour < STUDENT_NOTIFY_END_HOUR;
}

/**
 * A limit that falls at night is told as the last closing hour before it: a
 * student is not asked to act at 3 a. m. The real limit is still what the
 * server enforces.
 * @returns {Date}
 */
export function shownLimit(limit) {
  if (isStudentHour(limit)) return limit;
  const { year, month, day } = getZonedDateParts(limit, STUDENT_NOTIFY_TIMEZONE);
  const daysBack = localHour(limit) < STUDENT_NOTIFY_START_HOUR ? 1 : 0;
  return new Date(zonedWallTimeToTimestamp(year, month, day - daysBack, STUDENT_NOTIFY_END_HOUR * 60, STUDENT_NOTIFY_TIMEZONE));
}

/** "2 horas", "45 minutos", "1 hora y 30 minutos". */
export function durationText(ms) {
  const total = Math.max(1, Math.round(ms / MS_PER_MINUTE));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return [
    hours && `${hours} ${hours === 1 ? 'hora' : 'horas'}`,
    minutes && `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`,
  ].filter(Boolean).join(' y ');
}
