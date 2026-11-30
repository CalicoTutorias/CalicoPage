/**
 * Periods of the admin metrics page. Client-safe (no server imports): the
 * period picker and the API speak the same language.
 *
 * A period is two Bogotá calendar dates, `from` inclusive and `to` exclusive,
 * as 'YYYY-MM-DD' strings, plus a bucket ('week' | 'month'). Everything on the
 * page (KPIs, chart, breakdown, rankings, history) reads the same period, and
 * every tutoring session — with its money — counts on the day it is GIVEN, in
 * Bogotá time (UTC−5, no daylight saving).
 *
 * Dates are handled as UTC midnights standing for a Bogotá calendar day, so
 * the arithmetic never depends on the machine's time zone.
 */

export const BUCKETS = ['week', 'month'];
export const BOGOTA_UTC_OFFSET_HOURS = 5; // Bogotá = UTC−5 all year

/** Longest period the API serves, and the most weekly bars it draws. */
export const MAX_PERIOD_MONTHS = 36;
export const MAX_WEEK_BUCKETS = 60;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** 'YYYY-MM-DD' → UTC midnight Date for that calendar day, or null. */
export function parseDay(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : d;
}

/** UTC-midnight Date → 'YYYY-MM-DD'. */
export const formatDay = (d) => d.toISOString().slice(0, 10);

export const addDays = (d, n) => new Date(d.getTime() + n * DAY_MS);
export const addMonths = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
const monthStart = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** Monday of the ISO week containing `d` (DATE_TRUNC('week') semantics). */
export function weekStart(d) {
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDays(d, -dow);
}

/** Start of the bucket that contains `d`. */
export const bucketStart = (d, bucket) => (bucket === 'month' ? monthStart(d) : weekStart(d));
const nextBucket = (d, bucket) => (bucket === 'month' ? addMonths(d, 1) : addDays(d, 7));

/** Today's Bogotá calendar date as a UTC midnight. */
export function bogotaToday(now = new Date()) {
  const local = new Date(now.getTime() - BOGOTA_UTC_OFFSET_HOURS * 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

/** The real instant a Bogotá calendar day starts (00:00 Bogotá = 05:00 UTC). */
export function bogotaDayToInstant(day) {
  const d = typeof day === 'string' ? parseDay(day) : day;
  return new Date(d.getTime() + BOGOTA_UTC_OFFSET_HOURS * 3_600_000);
}

/** Bucket keys ('YYYY-MM-DD' of each bucket start) covering [from, to). */
export function bucketKeys(from, to, bucket) {
  const keys = [];
  for (let d = bucketStart(from, bucket); d < to; d = nextBucket(d, bucket)) keys.push(formatDay(d));
  return keys;
}

/**
 * The part of a bucket that falls inside the period: a week cut by the first
 * or last day of a month shows only its days in range.
 * @returns {{ from: string, to: string }} `to` exclusive
 */
export function bucketRange(key, bucket, period) {
  const start = parseDay(key);
  const end = nextBucket(start, bucket);
  const from = start < period.from ? period.from : start;
  const to = end > period.to ? period.to : end;
  return { from: formatDay(from), to: formatDay(to) };
}

const isMonthAligned = (from, to) => from.getUTCDate() === 1 && to.getUTCDate() === 1;
const monthsBetween = (from, to) =>
  (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());

/**
 * The period right before, of the same size, for the KPI comparison: whole
 * months shift by months (November → October), anything else by days.
 */
export function previousPeriod(from, to) {
  if (isMonthAligned(from, to)) {
    const n = monthsBetween(from, to);
    return { from: addMonths(from, -n), to: from };
  }
  const days = Math.round((to - from) / DAY_MS);
  return { from: addDays(from, -days), to: from };
}

/**
 * Validates raw query values.
 * @returns {{ ok: true, from: Date, to: Date, bucket: string } | { ok: false, error: string }}
 */
export function parsePeriod({ from, to, bucket }) {
  const f = parseDay(from);
  const t = parseDay(to);
  if (!f || !t) return { ok: false, error: 'INVALID_DATE' };
  if (t <= f) return { ok: false, error: 'INVALID_RANGE' };
  if (monthsBetween(f, t) > MAX_PERIOD_MONTHS) return { ok: false, error: 'RANGE_TOO_LONG' };
  const b = BUCKETS.includes(bucket) ? bucket : 'week';
  if (b === 'week' && bucketKeys(f, t, 'week').length > MAX_WEEK_BUCKETS) return { ok: false, error: 'TOO_MANY_WEEKS' };
  return { ok: true, from: f, to: t, bucket: b };
}

// ─── Presets of the period picker ────────────────────────────────────────

export const PRESETS = ['thisMonth', 'lastMonth', 'last3Months', 'last4Months', 'last12Months', 'thisYear'];
export const DEFAULT_PRESET = 'last3Months';

/**
 * A preset (or a chosen month, 'YYYY-MM') as a period. Rolling presets end
 * with the current month so the weeks still to come show as projection.
 * The bucket defaults to weeks up to a quarter and months beyond it.
 * @returns {{ from: string, to: string, bucket: 'week'|'month' }}
 */
export function presetPeriod(preset, now = new Date()) {
  const today = bogotaToday(now);
  const thisMonth = monthStart(today);
  const nextMonth = addMonths(thisMonth, 1);
  const make = (from, to, bucket) => ({ from: formatDay(from), to: formatDay(to), bucket });

  if (/^\d{4}-\d{2}$/.test(preset)) {
    const from = parseDay(`${preset}-01`);
    if (from) return make(from, addMonths(from, 1), 'week');
  }
  switch (preset) {
    case 'thisMonth':    return make(thisMonth, nextMonth, 'week');
    case 'lastMonth':    return make(addMonths(thisMonth, -1), thisMonth, 'week');
    case 'last4Months':  return make(addMonths(thisMonth, -3), nextMonth, 'month');
    case 'last12Months': return make(addMonths(thisMonth, -11), nextMonth, 'month');
    case 'thisYear':     return make(new Date(Date.UTC(today.getUTCFullYear(), 0, 1)), new Date(Date.UTC(today.getUTCFullYear() + 1, 0, 1)), 'month');
    case 'last3Months':
    default:             return make(addMonths(thisMonth, -2), nextMonth, 'week');
  }
}

/** Whether weekly bars fit the period (the picker disables "Semana" otherwise). */
export function weeksAllowed(from, to) {
  const f = typeof from === 'string' ? parseDay(from) : from;
  const t = typeof to === 'string' ? parseDay(to) : to;
  return Boolean(f && t) && bucketKeys(f, t, 'week').length <= MAX_WEEK_BUCKETS;
}
