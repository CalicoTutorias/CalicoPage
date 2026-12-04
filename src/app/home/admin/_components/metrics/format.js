/**
 * Formatting helpers of the metrics page. Dates are Bogotá calendar days as
 * 'YYYY-MM-DD' (src/shared/metrics/period.js), formatted in UTC so the browser's
 * time zone never moves them a day.
 */

import { addDays, parseDay } from '@/shared/metrics/period';

const intlLocale = (locale) => (locale === 'en' ? 'en-US' : 'es-CO');

/** "24 nov" for a week, "nov 2026" for a month. */
export function bucketLabel(key, bucket, locale) {
  const d = parseDay(key);
  if (!d) return key;
  const opts = bucket === 'month'
    ? { month: 'short', year: 'numeric', timeZone: 'UTC' }
    : { day: 'numeric', month: 'short', timeZone: 'UTC' };
  return d.toLocaleDateString(intlLocale(locale), opts);
}

/** "24 – 30 nov" style range of a [from, to) pair of days. */
export function rangeLabel(from, to, locale) {
  const f = parseDay(from);
  const tExcl = parseDay(to);
  if (!f || !tExcl) return '';
  const last = addDays(tExcl, -1);
  const fmt = (d, o) => d.toLocaleDateString(intlLocale(locale), { ...o, timeZone: 'UTC' });
  if (f.getTime() === last.getTime()) return fmt(f, { day: 'numeric', month: 'short', year: 'numeric' });
  const sameYear = f.getUTCFullYear() === last.getUTCFullYear();
  return `${fmt(f, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })} – ${fmt(last, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/** Short money for chart axes: "$90 mil", "$1,2 M". */
export function compactMoney(value, locale) {
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: 'COP',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value || 0);
}

/** "23 %" from a fraction. */
export function pct(fraction, locale) {
  return new Intl.NumberFormat(intlLocale(locale), { style: 'percent', maximumFractionDigits: 0 }).format(fraction || 0);
}

/**
 * Change against the previous period: `{ ratio, isNew }`, or null when both
 * are zero. `ratio` is relative (0.25 = +25 %); `isNew` when the previous
 * period had nothing to compare against.
 */
export function change(current, previous) {
  const c = Number(current) || 0;
  const p = Number(previous) || 0;
  if (p === 0) return c === 0 ? null : { ratio: null, isNew: true };
  return { ratio: (c - p) / Math.abs(p), isNew: false };
}
