import { businessDaysEnd, colombianHolidays } from '../business-days';

describe('colombianHolidays', () => {
  it('2027: the 19 of the published calendar', () => {
    expect(colombianHolidays(2027)).toEqual([
      '2027-01-01', '2027-01-11', '2027-03-22', '2027-03-25', '2027-03-26', '2027-05-01', '2027-05-10', '2027-05-31',
      '2027-06-07', '2027-07-05', '2027-07-12', '2027-07-20', '2027-08-07', '2027-08-16', '2027-10-18', '2027-11-01',
      '2027-11-15', '2027-12-08', '2027-12-25',
    ]);
  });
});

describe('businessDaysEnd (Bogotá days, the end is not included)', () => {
  const end = (from, count = 5) => businessDaysEnd(new Date(from), count).toISOString();

  it('a Monday with no holidays → the end of the next Monday', () => {
    expect(end('2027-02-01T15:00:00Z')).toBe('2027-02-09T05:00:00.000Z');
  });
  it('skips weekends and holidays (December 25 and January 1)', () => {
    expect(end('2026-12-22T15:00:00Z')).toBe('2026-12-31T05:00:00.000Z');
    expect(end('2026-12-29T15:00:00Z')).toBe('2027-01-07T05:00:00.000Z');
  });
  it('skips Holy Week', () => {
    expect(end('2027-03-19T15:00:00Z')).toBe('2027-04-01T05:00:00.000Z');
  });
  it('counts from the Bogotá day: 11 p.m. there is still that day', () => {
    expect(end('2027-02-02T04:00:00Z')).toBe(end('2027-02-01T15:00:00Z'));
  });
  it('bought on a Saturday → the five days of the week', () => {
    expect(end('2027-02-06T15:00:00Z')).toBe('2027-02-13T05:00:00.000Z');
  });
});
