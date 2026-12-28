/**
 * "Ingresos" of the tutor: metrics, chart and history come from one filtered
 * list, so they add up to the same in every period.
 */

import { formatDay } from '@/shared/metrics/period';
import {
  courseOptions, filterEntries, isValidRange, periodBefore, periodOf, summarize, toBars, toEntry,
} from '@/app/tutor/statistics/_lib/income';

// Wednesday, November 18, 2026, 10:00 in Bogotá.
const NOW = new Date('2026-11-18T15:00:00.000Z');

let n = 0;
function payment(sessionStart, overrides = {}) {
  n += 1;
  const { hours = 1, ...rest } = overrides;
  return {
    id: `p${n}`, courseId: 'c1', course: 'Cálculo', sessionStart, sessionStatus: 'Accepted',
    sessionEnd: new Date(new Date(sessionStart).getTime() + hours * 3_600_000).toISOString(),
    tutorPayoutState: 'owed', tutorOwed: 40000, createdAt: '2026-01-01T12:00:00.000Z', ...rest,
  };
}

const days = ({ from, to }) => [formatDay(from), formatDay(to)];
const view = (payments, preset, options) => {
  const period = periodOf(preset, { now: NOW, ...options });
  const list = filterEntries(payments.map(toEntry), period);
  return { period, list, metrics: summarize(list), bars: toBars(list, period) };
};

describe('periods', () => {
  it.each([
    ['week', ['2026-11-16', '2026-11-23'], ['2026-11-09', '2026-11-16']],
    ['month', ['2026-11-01', '2026-12-01'], ['2026-10-01', '2026-11-01']],
    ['semester', ['2026-07-01', '2027-01-01'], ['2026-01-01', '2026-07-01']],
  ])('%s, and the one before of the same length', (preset, current, before) => {
    const period = periodOf(preset, { now: NOW });
    expect(days(period)).toEqual(current);
    expect(days(periodBefore(period))).toEqual(before);
  });

  it('the first semester goes from January to June', () => {
    expect(days(periodOf('semester', { now: new Date('2026-06-30T20:00:00.000Z') }))).toEqual(['2026-01-01', '2026-07-01']);
  });

  it('the day changes at midnight in Bogotá, not in UTC', () => {
    // 23:30 of Sunday the 15th in Bogotá: still the week of the 9th.
    expect(days(periodOf('week', { now: new Date('2026-11-16T04:30:00.000Z') }))).toEqual(['2026-11-09', '2026-11-16']);
    expect(days(periodOf('week', { now: new Date('2026-11-16T05:00:00.000Z') }))).toEqual(['2026-11-16', '2026-11-23']);
  });

  it('custom dates include the last day and compare with as many days', () => {
    const period = periodOf('custom', { custom: { from: '2026-11-10', to: '2026-11-12' } });
    expect(days(period)).toEqual(['2026-11-10', '2026-11-13']);
    expect(days(periodBefore(period))).toEqual(['2026-11-07', '2026-11-10']);
  });

  it('"all" has no limits and nothing to compare with', () => {
    const period = periodOf('all', { now: NOW });
    expect(period).toMatchObject({ from: null, to: null });
    expect(periodBefore(period)).toBeNull();
  });

  it('rejects dates that are missing, impossible or backwards', () => {
    expect(isValidRange({ from: '2026-11-10', to: '2026-11-10' })).toBe(true);
    expect(isValidRange({ from: '2026-11-11', to: '2026-11-10' })).toBe(false);
    expect(isValidRange({ from: '', to: '2026-11-10' })).toBe(false);
    expect(isValidRange({ from: '2026-02-30', to: '2026-11-10' })).toBe(false);
    expect(isValidRange()).toBe(false);
  });
});

describe('which day a payment counts on', () => {
  it('the day of its session in Bogotá, whenever it was paid', () => {
    const lastMinute = payment('2026-12-01T04:59:00.000Z'); // Nov 30, 23:59
    const firstMinute = payment('2026-12-01T05:00:00.000Z'); // Dec 1, 00:00
    expect(view([lastMinute, firstMinute], 'month').list.map(({ id }) => id)).toEqual([lastMinute.id]);
  });

  it('"all" has payments of any year', () => {
    expect(view([payment('2023-02-01T15:00:00.000Z'), payment('2027-02-01T15:00:00.000Z')], 'all').metrics.earnings).toBe(80000);
  });

  it('the course narrows the same list', () => {
    const entries = [payment('2026-11-17T15:00:00.000Z'), payment('2026-11-17T17:00:00.000Z', { courseId: 'c2', course: 'Álgebra' })].map(toEntry);
    expect(filterEntries(entries, { courseId: 'c2' })).toHaveLength(1);
    expect(courseOptions(entries)).toEqual([{ value: 'c2', label: 'Álgebra' }, { value: 'c1', label: 'Cálculo' }]);
  });
});

describe('what adds up', () => {
  const payments = [
    payment('2024-03-05T15:00:00.000Z', { tutorPayoutState: 'paid', tutorOwed: 42500 }), // stored at 85 %
    payment('2026-04-10T15:00:00.000Z', { tutorPayoutState: 'paid', tutorOwed: 42500 }),
    payment('2026-08-03T15:00:00.000Z', { tutorPayoutState: 'paid', tutorOwed: 33333.33, hours: 1.5 }), // coupon
    payment('2026-10-20T15:00:00.000Z', { tutorPayoutState: 'paid', fromPackage: true, tutorOwed: 36000 }),
    payment('2026-11-03T15:00:00.000Z', { tutorPayoutState: 'paid', tutorOwed: 40000 }),
    payment('2026-11-12T15:00:00.000Z', { lateCancellation: true, sessionStatus: 'Canceled', tutorOwed: 20000 }),
    payment('2026-11-17T15:00:00.000Z', { tutorOwed: 40000, hours: 2 }),
    payment('2026-11-19T15:00:00.000Z', { tutorPayoutState: 'upcoming' }),
    payment('2026-11-17T18:00:00.000Z', { tutorPayoutState: 'awaiting_student' }),
    payment('2026-11-17T20:00:00.000Z', { tutorPayoutState: 'under_review' }),
    payment('2026-11-16T15:00:00.000Z', { tutorPayoutState: 'canceled', sessionStatus: 'Canceled' }),
    payment('2026-11-16T16:00:00.000Z', { tutorPayoutState: 'failed' }),
  ];
  const custom = { from: '2026-10-15', to: '2026-11-15' };

  it.each([
    ['week', 40000], ['month', 100000], ['semester', 169333.33], ['all', 254333.33], ['custom', 96000],
  ])('%s: metrics, chart and history say the same', (preset, expected) => {
    const { list, metrics, bars, period } = view(payments, preset, { custom });
    const history = list.filter(({ earned }) => earned).reduce((sum, { amount }) => sum + amount, 0);
    expect(metrics.earnings).toBeCloseTo(expected, 2);
    expect(history).toBeCloseTo(expected, 2);
    expect(metrics.received + metrics.pending).toBeCloseTo(expected, 2);
    if (preset === 'week') {
      expect(bars).toEqual([]); // one week is one bar: no chart
      return;
    }
    expect(bars.reduce((sum, { amount }) => sum + amount, 0)).toBeCloseTo(expected, 2);
    // Each bar is the sum of the payments it filters.
    for (const bar of bars) expect(summarize(filterEntries(list, bar)).earnings).toBeCloseTo(bar.amount, 2);
    if (period.from) expect(bars.every(({ from, to }) => from >= period.from && to <= period.to)).toBe(true);
  });

  it('a late cancellation is income, but not a session nor hours', () => {
    expect(view(payments, 'month').metrics).toMatchObject({ earnings: 100000, count: 3, sessions: 2, hours: 3 });
  });
});

describe('the bars', () => {
  it('a month is drawn by week, cut at its edges', () => {
    const { bars } = view([payment('2026-11-01T15:00:00.000Z'), payment('2026-11-30T15:00:00.000Z')], 'month');
    expect(bars.map(days)).toEqual([
      ['2026-11-01', '2026-11-02'], ['2026-11-02', '2026-11-09'], ['2026-11-09', '2026-11-16'],
      ['2026-11-16', '2026-11-23'], ['2026-11-23', '2026-11-30'], ['2026-11-30', '2026-12-01'],
    ]);
  });

  it('a semester is drawn by month, empty ones included', () => {
    const { bars } = view([payment('2026-07-10T15:00:00.000Z'), payment('2026-11-10T15:00:00.000Z')], 'semester');
    expect(bars.map(({ amount }) => amount)).toEqual([40000, 0, 0, 0, 40000, 0]);
  });

  it('"all" and custom dates go from the first to the last payment', () => {
    const payments = [payment('2025-11-10T15:00:00.000Z'), payment('2026-02-10T15:00:00.000Z')];
    expect(view(payments, 'all').bars.map(({ key }) => key)).toEqual(['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01']);
    expect(view(payments, 'custom', { custom: { from: '2020-01-01', to: '2026-12-31' } }).bars).toHaveLength(4);
  });

  it('there is no chart with fewer than two bars with money', () => {
    const free = payment('2026-08-10T15:00:00.000Z', { tutorOwed: 0 });
    expect(view([free, payment('2026-11-10T15:00:00.000Z'), payment('2026-11-12T15:00:00.000Z')], 'semester').bars).toEqual([]);
  });
});
