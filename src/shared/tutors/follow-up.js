/**
 * Seguimiento de tutores (plan F9.1): the rule the team set and the periods
 * the admin report reads. Client- and server-safe: the page labels its period
 * picker with the same semesters the API counts.
 *
 * The rule (team decisions, 2027-1): with 5 rejected sessions, or 3 between
 * cancellations and no-shows, someone talks with the tutor. Nothing is
 * automatic: the report only says who reached it.
 *
 * Semesters follow the calendar in Bogotá time (UTC−5, no daylight saving):
 * January–June is "YYYY-1" and July–December is "YYYY-2".
 */

export const FOLLOW_UP_THRESHOLDS = Object.freeze({
  /** Sessions the tutor rejected. */
  rejected: 5,
  /** Cancellations charged to the tutor plus their no-shows, together. */
  cancelledOrNoShow: 3,
});

export const FOLLOW_UP_PERIODS = ['current', 'previous', 'all'];
export const DEFAULT_FOLLOW_UP_PERIOD = 'current';

const BOGOTA_OFFSET_HOURS = 5;
const HOUR_MS = 3_600_000;

/** Bogotá midnight of the 1st of `month` (0-based, may overflow into next year) as a UTC Date. */
const bogotaMonthStart = (year, month) => new Date(Date.UTC(year, month, 1, BOGOTA_OFFSET_HOURS));

/** The semester `date` falls in, in Bogotá time: { year, half: 1 | 2 }. */
export function semesterOf(date) {
  const bogota = new Date(date.getTime() - BOGOTA_OFFSET_HOURS * HOUR_MS);
  return { year: bogota.getUTCFullYear(), half: bogota.getUTCMonth() < 6 ? 1 : 2 };
}

/** [from, to) of a semester as UTC instants, with its label ("2027-1"). */
export function semesterRange({ year, half }) {
  const firstMonth = half === 1 ? 0 : 6;
  return {
    from: bogotaMonthStart(year, firstMonth),
    to: bogotaMonthStart(year, firstMonth + 6),
    label: `${year}-${half}`,
  };
}

/** The semester before `{ year, half }`. */
export function previousSemester({ year, half }) {
  return half === 1 ? { year: year - 1, half: 2 } : { year, half: 1 };
}

/**
 * Range of a report period. 'all' has no bounds (from/to/label null).
 * @param {'current'|'previous'|'all'} period
 * @param {Date} [now]
 * @returns {{ from: Date|null, to: Date|null, label: string|null }}
 */
export function followUpPeriodRange(period, now = new Date()) {
  if (period === 'all') return { from: null, to: null, label: null };
  const current = semesterOf(now);
  if (period === 'previous') return semesterRange(previousSemester(current));
  if (period === 'current') return semesterRange(current);
  throw new Error(`Unknown follow-up period: ${period}`);
}

/**
 * Which parts of the rule a tutor reached in the period. `noShows` is null
 * while the page does not record no-shows (plan F7): it then adds nothing.
 * @returns {Array<'rejected'|'cancelledOrNoShow'>} empty when none.
 */
export function followUpReasons({ rejected = 0, cancelled = 0, noShows = null }) {
  const reasons = [];
  if (rejected >= FOLLOW_UP_THRESHOLDS.rejected) reasons.push('rejected');
  if (cancelled + (noShows ?? 0) >= FOLLOW_UP_THRESHOLDS.cancelledOrNoShow) reasons.push('cancelledOrNoShow');
  return reasons;
}
