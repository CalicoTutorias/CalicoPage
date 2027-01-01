import { daysOf, durationsOf, orderHours, sessionPrice } from '@/app/components/AvailabilityCalendar/bookingHours';
import { computeSessionAmount } from '@/lib/payments/pricing';
import { tutorPricePerHour } from '@/shared/payments/tutor-price';

const tutor = (id, extra) => ({ id, reviewCount: 0, overallReviewCount: 0, pricePerHour: 40000, ...extra });
const at = (hour, day = 4) => new Date(2030, 2, day, hour);
const slot = (date, options) => ({
  startTimestamp: date.toISOString(),
  options: Object.entries(options).map(([tutorId, durations]) => ({ tutorId, durations })),
});
const hour = (h, ...tutorIds) => ({ start: at(h), end: at(h + 1), tutorIds });
const order = (hours, tutors, by) => orderHours(hours, tutors, by)
  .map(({ start, tutors: list }) => [start.getHours(), ...list.map(({ id }) => id)].join(' '));

describe('days of a length', () => {
  const slots = [
    slot(at(8), { a: [60, 90], b: [60] }),
    slot(at(10), { b: [60] }),
    slot(at(8, 5), { a: [60, 90] }),
  ];

  it('groups the tutors by day and hour', () => {
    const days = daysOf(slots, 60);
    expect(days.map(({ key }) => key)).toEqual(['2030-03-04', '2030-03-05']);
    expect(days[0].hours.map(({ tutorIds }) => tutorIds)).toEqual([['a', 'b'], ['b']]);
  });

  it('a longer one leaves out the hours, the tutors and the days that do not allow it', () => {
    expect(durationsOf(slots)).toEqual([60, 90]);
    const days = daysOf(slots, 90);
    expect(days[0].hours).toEqual([{ start: at(8), end: new Date(2030, 2, 4, 9, 30), tutorIds: ['a'] }]);
    expect(daysOf(slots, 120)).toEqual([]);
  });
});

describe('the order', () => {
  it('puts the tutors of the same university first inside an hour, without moving the hours', () => {
    const tutors = [tutor('a'), tutor('b'), tutor('c', { sameUniversity: true })];
    expect(order([hour(8, 'a', 'b'), hour(9, 'a', 'b', 'c')], tutors, 'time')).toEqual(['8 a b', '9 c a b']);
  });

  it('by price the cheapest rules and the university only breaks a tie', () => {
    const tutors = [tutor('a'), tutor('b', { pricePerHour: 30000 }), tutor('c', { sameUniversity: true })];
    expect(order([hour(8, 'a', 'b', 'c')], tutors, 'price')).toEqual(['8 b c a']);
  });

  it('by time keeps the order of the server inside each hour', () => {
    expect(order([hour(8, 'b', 'a'), hour(9, 'b')], [tutor('a'), tutor('b')], 'time')).toEqual(['8 a b', '9 b']);
  });

  it('by price: the cheapest hour first, a tie by the nearest hour, no price last', () => {
    const tutors = [tutor('a', { pricePerHour: null }), tutor('b', { pricePerHour: 50000 }), tutor('c'), tutor('d')];
    expect(order([hour(8, 'a'), hour(9, 'b'), hour(10, 'b', 'd'), hour(11, 'c')], tutors, 'price'))
      .toEqual(['10 d b', '11 c', '9 b', '8 a']);
  });

  it('by rating: as the server ranks them; with the same reviews, the nearest hour', () => {
    const tutors = [tutor('a', { rating: 4.8, reviewCount: 9 }), tutor('b'), tutor('c')];
    expect(order([hour(8, 'c'), hour(9, 'b'), hour(10, 'a', 'b')], tutors, 'rating')).toEqual(['10 a b', '8 c', '9 b']);
  });
});

it.each([60, 90, 120])('the price of %i min is the one of the charge', (minutes) => {
  const course = { basePrice: 35000 };
  const tutorPrice = 41333;
  expect(sessionPrice(tutorPricePerHour({ ...course, tutorPrice }), minutes)).toBe(computeSessionAmount({
    course, tutorPrice, startTimestamp: at(8), endTimestamp: new Date(at(8).getTime() + minutes * 60_000),
  }));
  expect(sessionPrice(null, minutes)).toBeNull();
});
