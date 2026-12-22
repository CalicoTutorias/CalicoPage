/**
 * Seguimiento de tutores (plan F9.1): semesters in Bogotá time and the team's
 * rule (5 rejections, or 3 between cancellations and no-shows).
 */
import {
  FOLLOW_UP_THRESHOLDS,
  followUpPeriodRange,
  followUpReasons,
  previousSemester,
  semesterOf,
  semesterRange,
} from '@/shared/tutors/follow-up';

describe('semesterOf', () => {
  it('uses Bogotá time: New Year in UTC is still December in Bogotá', () => {
    // 2027-01-01 03:00 UTC = 2026-12-31 22:00 in Bogotá
    expect(semesterOf(new Date('2027-01-01T03:00:00Z'))).toEqual({ year: 2026, half: 2 });
    // 2027-01-01 05:00 UTC = Bogotá midnight
    expect(semesterOf(new Date('2027-01-01T05:00:00Z'))).toEqual({ year: 2027, half: 1 });
  });

  it('splits the year in January–June and July–December', () => {
    expect(semesterOf(new Date('2027-06-30T12:00:00Z'))).toEqual({ year: 2027, half: 1 });
    expect(semesterOf(new Date('2027-07-01T05:00:00Z'))).toEqual({ year: 2027, half: 2 });
    expect(semesterOf(new Date('2027-07-01T04:59:59Z'))).toEqual({ year: 2027, half: 1 });
  });
});

describe('semesterRange', () => {
  it('spans Bogotá midnight to Bogotá midnight, with its label', () => {
    expect(semesterRange({ year: 2027, half: 1 })).toEqual({
      from: new Date('2027-01-01T05:00:00Z'),
      to: new Date('2027-07-01T05:00:00Z'),
      label: '2027-1',
    });
    expect(semesterRange({ year: 2026, half: 2 })).toEqual({
      from: new Date('2026-07-01T05:00:00Z'),
      to: new Date('2027-01-01T05:00:00Z'),
      label: '2026-2',
    });
  });
});

describe('previousSemester', () => {
  it('goes back across the year', () => {
    expect(previousSemester({ year: 2027, half: 1 })).toEqual({ year: 2026, half: 2 });
    expect(previousSemester({ year: 2027, half: 2 })).toEqual({ year: 2027, half: 1 });
  });
});

describe('followUpPeriodRange', () => {
  const NOW = new Date('2026-12-22T15:00:00Z');

  it('maps each period to its semester', () => {
    expect(followUpPeriodRange('current', NOW).label).toBe('2026-2');
    expect(followUpPeriodRange('previous', NOW).label).toBe('2026-1');
    expect(followUpPeriodRange('all', NOW)).toEqual({ from: null, to: null, label: null });
  });

  it('refuses an unknown period', () => {
    expect(() => followUpPeriodRange('week', NOW)).toThrow('Unknown follow-up period');
  });
});

describe('followUpReasons', () => {
  it('matches the team rule', () => {
    expect(FOLLOW_UP_THRESHOLDS).toEqual({ rejected: 5, cancelledOrNoShow: 3 });
  });

  it('flags 5 rejections, not 4', () => {
    expect(followUpReasons({ rejected: 4, cancelled: 0 })).toEqual([]);
    expect(followUpReasons({ rejected: 5, cancelled: 0 })).toEqual(['rejected']);
  });

  it('flags 3 cancellations and no-shows together', () => {
    expect(followUpReasons({ rejected: 0, cancelled: 2, noShows: null })).toEqual([]);
    expect(followUpReasons({ rejected: 0, cancelled: 3, noShows: null })).toEqual(['cancelledOrNoShow']);
    expect(followUpReasons({ rejected: 0, cancelled: 2, noShows: 1 })).toEqual(['cancelledOrNoShow']);
  });

  it('can flag both', () => {
    expect(followUpReasons({ rejected: 6, cancelled: 3 })).toEqual(['rejected', 'cancelledOrNoShow']);
  });
});
