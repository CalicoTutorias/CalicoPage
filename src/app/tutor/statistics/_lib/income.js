/**
 * The figures of "Ingresos". Pure: one filtered list of payments feeds the
 * metrics, the chart and the history, so they always add up to the same.
 *
 * A payment counts on the day its session is given, as in the tutor home and
 * the admin metrics, in Bogotá time. Days are UTC midnights that stand for a
 * Bogotá calendar day (src/shared/metrics/period.js), and every `to` is
 * exclusive.
 */

import {
  addDays, addMonths, bogotaToday, bucketKeys, bucketRange, bucketStart, formatDay, parseDay, previousPeriod, weekStart,
} from '@/shared/metrics/period';

export const PRESETS = ['week', 'month', 'semester', 'all', 'custom'];
export const DEFAULT_PRESET = 'semester';

/** Custom periods up to a quarter are drawn by week; longer ones, by month. */
const MAX_DAYS_BY_WEEK = 92;
const DAY_MS = 86_400_000;
const EARNED_STATES = new Set(['paid', 'owed']);
const CLOSED_SESSIONS = new Set(['Canceled', 'Rejected']);

/** Whether two 'YYYY-MM-DD' days, both included, make a period. */
export function isValidRange({ from, to } = {}) {
  const start = parseDay(from);
  const end = parseDay(to);
  return Boolean(start && end) && start <= end;
}

/**
 * @param {'week'|'month'|'semester'|'all'|'custom'} preset
 * @param {{ now?: Date, custom?: { from: string, to: string } }} [options] `custom.to` is included in the period
 * @returns {{ preset: string, from: Date|null, to: Date|null, bucket: 'week'|'month' }} `all` has no limits
 */
export function periodOf(preset, { now = new Date(), custom } = {}) {
  const today = bogotaToday(now);
  switch (preset) {
    case 'week': {
      const from = weekStart(today);
      return { preset, from, to: addDays(from, 7), bucket: 'week' };
    }
    case 'month':
      return { preset, from: addMonths(today, 0), to: addMonths(today, 1), bucket: 'week' };
    case 'semester': {
      const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() < 6 ? 0 : 6, 1));
      return { preset, from, to: addMonths(from, 6), bucket: 'month' };
    }
    case 'custom': {
      const from = parseDay(custom.from);
      const to = addDays(parseDay(custom.to), 1);
      return { preset, from, to, bucket: (to - from) / DAY_MS <= MAX_DAYS_BY_WEEK ? 'week' : 'month' };
    }
    default:
      return { preset: 'all', from: null, to: null, bucket: 'month' };
  }
}

/** The period right before, of the same length; null for `all`. */
export const periodBefore = ({ from, to }) => (from ? previousPeriod(from, to) : null);

/**
 * One payment as the screen uses it. `amount` is the tutor's share stored on
 * the payment, which the server reads with tutorOwedFor. It is `earned` when
 * Calico already transferred it or owes it (tutor-payout-state.js).
 */
export function toEntry(payment) {
  const at = payment.sessionStart ?? payment.createdAt;
  const earned = EARNED_STATES.has(payment.tutorPayoutState);
  const hours = (new Date(payment.sessionEnd) - new Date(payment.sessionStart)) / 3_600_000;
  return {
    id: payment.id,
    day: bogotaToday(new Date(at)),
    at,
    amount: Number(payment.tutorOwed) || 0,
    state: payment.tutorPayoutState,
    earned,
    // A late cancellation is paid in part, but nobody gave that session.
    given: earned && !CLOSED_SESSIONS.has(payment.sessionStatus),
    hours: hours > 0 ? hours : 0,
    payment,
  };
}

/** Entries of a period and a course (either can be null), the most recent first. */
export function filterEntries(entries, { from = null, to = null, courseId = null } = {}) {
  return entries
    .filter((entry) => (!from || entry.day >= from) && (!to || entry.day < to)
      && (!courseId || entry.payment.courseId === courseId))
    .sort((a, b) => new Date(b.at) - new Date(a.at));
}

const total = (entries) => Math.round(entries.reduce((sum, entry) => sum + entry.amount, 0) * 100) / 100;

/** @returns {{ earnings: number, received: number, pending: number, sessions: number, hours: number, count: number }} */
export function summarize(entries) {
  const earned = entries.filter((entry) => entry.earned);
  const given = entries.filter((entry) => entry.given);
  return {
    earnings: total(earned),
    received: total(earned.filter((entry) => entry.state === 'paid')),
    pending: total(earned.filter((entry) => entry.state === 'owed')),
    sessions: given.length,
    hours: given.reduce((sum, entry) => sum + entry.hours, 0),
    count: earned.length,
  };
}

/**
 * The bars of the chart: earnings per week or month, empty ones included. A
 * preset draws its whole period; `all` and custom dates, from the first to the
 * last payment. With fewer than two bars with money there is no chart: [].
 * @returns {Array<{ key: string, from: Date, to: Date, amount: number }>}
 */
export function toBars(entries, { preset, from, to, bucket }) {
  const earned = entries.filter((entry) => entry.earned && entry.amount > 0);
  const byBucket = new Map();
  for (const entry of earned) {
    const key = formatDay(bucketStart(entry.day, bucket));
    byBucket.set(key, [...(byBucket.get(key) ?? []), entry]);
  }
  if (byBucket.size < 2) return [];

  const days = earned.map((entry) => entry.day.getTime());
  const range = preset === 'all' || preset === 'custom'
    ? { from: new Date(Math.min(...days)), to: addDays(new Date(Math.max(...days)), 1) }
    : { from, to };
  // A week cut by the edge of the period shows only its days inside it.
  const limits = from ? { from, to } : { from: bucketStart(range.from, bucket), to: addMonths(range.to, 1) };
  return bucketKeys(range.from, range.to, bucket).map((key) => {
    const part = bucketRange(key, bucket, limits);
    return { key, from: parseDay(part.from), to: parseDay(part.to), amount: total(byBucket.get(key) ?? []) };
  });
}

/** Courses with a payment, by name: [{ value, label }]. */
export function courseOptions(entries, locale = 'es') {
  const names = new Map(entries.filter(({ payment }) => payment.courseId).map(({ payment }) => [payment.courseId, payment.course]));
  return [...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, locale));
}
