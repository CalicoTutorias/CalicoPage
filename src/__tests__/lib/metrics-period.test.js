/**
 * @jest-environment node
 */
import {
  bogotaDayToInstant, bogotaToday, bucketKeys, bucketRange, parseDay, parsePeriod, presetPeriod, previousPeriod, weeksAllowed,
} from '@/shared/metrics/period';

const day = parseDay;

describe('metrics period', () => {
  it('reads Bogotá calendar days and their real start instant', () => {
    expect(day('2026-02-30')).toBeNull();
    expect(bogotaDayToInstant('2026-11-01').toISOString()).toBe('2026-11-01T05:00:00.000Z');
    // 8 p. m. Bogotá on the 30th is already December 1st in UTC.
    expect(bogotaToday(new Date('2026-12-01T01:00:00Z')).toISOString().slice(0, 10)).toBe('2026-11-30');
  });

  it('lists Monday weeks and month buckets covering the period', () => {
    expect(bucketKeys(day('2026-11-01'), day('2026-12-01'), 'week'))
      .toEqual(['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    expect(bucketKeys(day('2026-09-01'), day('2026-12-01'), 'month')).toEqual(['2026-09-01', '2026-10-01', '2026-11-01']);
    const period = { from: day('2026-11-01'), to: day('2026-12-01') };
    expect(bucketRange('2026-11-30', 'week', period)).toEqual({ from: '2026-11-30', to: '2026-12-01' });
  });

  it('compares whole months with the months before and other ranges by days', () => {
    const m = previousPeriod(day('2026-09-01'), day('2026-12-01'));
    expect([m.from, m.to].map((d) => d.toISOString().slice(0, 10))).toEqual(['2026-06-01', '2026-09-01']);
    const d = previousPeriod(day('2026-11-10'), day('2026-11-17'));
    expect([d.from, d.to].map((x) => x.toISOString().slice(0, 10))).toEqual(['2026-11-03', '2026-11-10']);
  });

  it('builds presets from today in Bogotá', () => {
    const now = new Date('2026-11-29T22:00:00Z');
    expect(presetPeriod('last3Months', now)).toEqual({ from: '2026-09-01', to: '2026-12-01', bucket: 'week' });
    expect(presetPeriod('lastMonth', now)).toEqual({ from: '2026-10-01', to: '2026-11-01', bucket: 'week' });
    expect(presetPeriod('last12Months', now)).toEqual({ from: '2025-12-01', to: '2026-12-01', bucket: 'month' });
    expect(presetPeriod('2026-08', now)).toEqual({ from: '2026-08-01', to: '2026-09-01', bucket: 'week' });
  });

  it('rejects bad or oversized periods', () => {
    expect(parsePeriod({ from: '2026-11-01', to: '2026-11-01' })).toEqual({ ok: false, error: 'INVALID_RANGE' });
    expect(parsePeriod({ from: 'x', to: '2026-11-01' }).ok).toBe(false);
    expect(parsePeriod({ from: '2020-01-01', to: '2026-01-01', bucket: 'month' }).error).toBe('RANGE_TOO_LONG');
    expect(parsePeriod({ from: '2024-01-01', to: '2026-01-01', bucket: 'week' }).error).toBe('TOO_MANY_WEEKS');
    expect(weeksAllowed('2026-01-01', '2027-01-01')).toBe(true);
    expect(parsePeriod({ from: '2026-11-01', to: '2026-12-01', bucket: 'nope' })).toEqual(expect.objectContaining({ ok: true, bucket: 'week' }));
  });
});
