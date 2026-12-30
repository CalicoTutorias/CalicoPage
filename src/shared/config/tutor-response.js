/**
 * Times of the tutor's answer to a paid session, and the hours at which Calico
 * writes to a student about one nobody answered. All optional: the app starts
 * with these defaults. Server only (the browser does not see these variables).
 */

import { DEFAULT_TIMEZONE, readPositiveNumber } from './availability';

/** Minutes a tutor has to confirm or decline, from the moment they are asked. */
export const TUTOR_RESPONSE_WINDOW_MINUTES = readPositiveNumber('TUTOR_RESPONSE_WINDOW_MINUTES', 120);

/** The reminder goes out when this many minutes are left to take the same time. */
export const REBOOK_REMINDER_MINUTES = readPositiveNumber('REBOOK_REMINDER_MINUTES', 20);

/** How late the reminder may be; past it, it is not sent. At least twice the job's interval. */
export const REBOOK_REMINDER_TOLERANCE_MINUTES = readPositiveNumber('REBOOK_REMINDER_TOLERANCE_MINUTES', 10);

const startHour = readPositiveNumber('STUDENT_NOTIFY_START_HOUR', 10);
const endHour = readPositiveNumber('STUDENT_NOTIFY_END_HOUR', 22);
const validHours = Number.isInteger(startHour) && Number.isInteger(endHour) && startHour < endHour && endHour <= 24;

/** Students are written to from START (included) to END (not included). */
export const STUDENT_NOTIFY_START_HOUR = validHours ? startHour : 10;
export const STUDENT_NOTIFY_END_HOUR = validHours ? endHour : 22;

function readTimeZone() {
  const zone = process.env.STUDENT_NOTIFY_TIMEZONE;
  if (!zone) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    console.warn(`[shared/config/tutor-response] STUDENT_NOTIFY_TIMEZONE="${zone}" is not a time zone; using ${DEFAULT_TIMEZONE}.`);
    return DEFAULT_TIMEZONE;
  }
}

export const STUDENT_NOTIFY_TIMEZONE = readTimeZone();
