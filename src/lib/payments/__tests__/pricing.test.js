/**
 * @jest-environment node
 *
 * Unit tests for `src/lib/payments/pricing.js`.
 *
 * Pricing is per hour: the tutor's own price in the course, or Course.basePrice
 * (the recommended one); the charge is price/hour × session length.
 */

jest.mock('@/lib/repositories/academic.repository', () => ({
  findCourseById: jest.fn(),
  findTutorCourse: jest.fn(),
}));

const { findCourseById, findTutorCourse } = require('@/lib/repositories/academic.repository');
const {
  pricePerHour,
  sessionDurationHours,
  computeSessionAmount,
  resolveSessionAmount,
  PricingError,
} = require('@/lib/payments/pricing');

beforeEach(() => {
  jest.clearAllMocks();
  findTutorCourse.mockResolvedValue(null);
});

// 1-hour and 2-hour windows reused across tests.
const start = new Date('2026-05-03T13:00:00.000Z');
const oneHourEnd = new Date('2026-05-03T14:00:00.000Z');
const twoHourEnd = new Date('2026-05-03T15:00:00.000Z');
const ninetyMinEnd = new Date('2026-05-03T14:30:00.000Z');

describe('pricePerHour', () => {
  it('returns basePrice as the authoritative price', () => {
    expect(pricePerHour({ basePrice: 50000 })).toBe(50000);
  });

  it('coerces Prisma Decimal-like values to numbers', () => {
    expect(pricePerHour({ basePrice: { toString: () => '40000' } })).toBe(40000);
  });

  it('throws NO_PRICE when basePrice is null or zero', () => {
    expect(() => pricePerHour({ basePrice: null }))
      .toThrow(expect.objectContaining({ code: 'NO_PRICE' }));
    expect(() => pricePerHour({ basePrice: 0 }))
      .toThrow(expect.objectContaining({ code: 'NO_PRICE' }));
  });
});

describe('sessionDurationHours', () => {
  it('returns whole hours for an exact window', () => {
    expect(sessionDurationHours(start, twoHourEnd)).toBe(2);
  });

  it('returns fractional hours for a 90-minute window', () => {
    expect(sessionDurationHours(start, ninetyMinEnd)).toBe(1.5);
  });

  it('accepts ISO strings as well as Date objects', () => {
    expect(sessionDurationHours(start.toISOString(), oneHourEnd.toISOString())).toBe(1);
  });

  it('throws BAD_INTERVAL for a non-positive or invalid interval', () => {
    expect(() => sessionDurationHours(twoHourEnd, start))
      .toThrow(expect.objectContaining({ code: 'BAD_INTERVAL' }));
    expect(() => sessionDurationHours('nope', oneHourEnd))
      .toThrow(expect.objectContaining({ code: 'BAD_INTERVAL' }));
  });
});

describe('computeSessionAmount', () => {
  it('charges price/hour × hours — a 2-hour booking is double', () => {
    const course = { basePrice: 40000 };
    expect(computeSessionAmount({ course, startTimestamp: start, endTimestamp: oneHourEnd })).toBe(40000);
    expect(computeSessionAmount({ course, startTimestamp: start, endTimestamp: twoHourEnd })).toBe(80000);
  });

  it('prices a 90-minute session at 1.5× the hourly rate', () => {
    expect(
      computeSessionAmount({ course: { basePrice: 40000 }, startTimestamp: start, endTimestamp: ninetyMinEnd }),
    ).toBe(60000);
  });

  it('rounds to the nearest COP', () => {
    // 33333/h × 1.5h = 49999.5 → 50000
    expect(
      computeSessionAmount({ course: { basePrice: 33333 }, startTimestamp: start, endTimestamp: ninetyMinEnd }),
    ).toBe(50000);
  });
});

describe('resolveSessionAmount', () => {
  it('loads the course and returns the authoritative amount + breakdown', async () => {
    findCourseById.mockResolvedValue({ id: 'c1', basePrice: 40000 });

    const result = await resolveSessionAmount({
      tutorId: 't1',
      courseId: 'c1',
      startTimestamp: start,
      endTimestamp: twoHourEnd,
    });

    expect(findCourseById).toHaveBeenCalledWith('c1');
    expect(result).toEqual({
      amount: 80000, pricePerHour: 40000, hours: 2, groupSize: 1, groupSurcharge: 0, totalAmount: 80000,
    });
  });

  it('adds 10 % of the price per hour per extra person per hour on top of the base price', async () => {
    findCourseById.mockResolvedValue({ id: 'c1', basePrice: 40000 });

    const result = await resolveSessionAmount({
      tutorId: 't1',
      courseId: 'c1',
      startTimestamp: '2026-06-01T15:00:00.000Z',
      endTimestamp: '2026-06-01T16:30:00.000Z',
      groupSize: 3,
    });

    // base 40 000 × 1.5 h = 60 000 · surcharge 2 people × 4 000 × 1.5 h = 12 000
    expect(result).toMatchObject({ amount: 60000, groupSize: 3, groupSurcharge: 12000, totalAmount: 72000 });
  });

  it("charges the tutor's own price when they have one, surcharge included", async () => {
    findCourseById.mockResolvedValue({ id: 'c1', basePrice: 45000 });
    findTutorCourse.mockResolvedValue({ pricePerHour: '50000.00' });

    const result = await resolveSessionAmount({ tutorId: 't1', courseId: 'c1', startTimestamp: start, endTimestamp: ninetyMinEnd, groupSize: 2 });

    expect(findTutorCourse).toHaveBeenCalledWith('t1', 'c1');
    expect(result).toMatchObject({ pricePerHour: 50000, amount: 75000, groupSurcharge: 7500, totalAmount: 82500 });
  });

  it('throws MISSING_TUTOR instead of quietly charging the recommended price', async () => {
    await expect(resolveSessionAmount({ courseId: 'c1', startTimestamp: start, endTimestamp: oneHourEnd }))
      .rejects.toMatchObject({ name: 'PricingError', code: 'MISSING_TUTOR' });
  });

  it('throws MISSING_COURSE when no courseId is given', async () => {
    await expect(
      resolveSessionAmount({ courseId: null, startTimestamp: start, endTimestamp: oneHourEnd }),
    ).rejects.toMatchObject({ name: 'PricingError', code: 'MISSING_COURSE' });
    expect(findCourseById).not.toHaveBeenCalled();
  });

  it('throws COURSE_NOT_FOUND when the course does not exist', async () => {
    findCourseById.mockResolvedValue(null);
    await expect(
      resolveSessionAmount({ tutorId: 't1', courseId: 'ghost', startTimestamp: start, endTimestamp: oneHourEnd }),
    ).rejects.toMatchObject({ code: 'COURSE_NOT_FOUND' });
  });

  it('propagates NO_PRICE for a course without a valid price', async () => {
    findCourseById.mockResolvedValue({ id: 'c1', basePrice: null });
    await expect(
      resolveSessionAmount({ tutorId: 't1', courseId: 'c1', startTimestamp: start, endTimestamp: oneHourEnd }),
    ).rejects.toMatchObject({ code: 'NO_PRICE' });
  });

  it('exports a PricingError class', () => {
    expect(new PricingError('x', 'NO_PRICE')).toBeInstanceOf(Error);
  });
});
