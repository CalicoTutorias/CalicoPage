/**
 * The hours a student can book, by day. Pure: no React and no API. `slots` are
 * the ones of GET /api/courses/[id]/availability:
 * [{ startTimestamp, options: [{ tutorId, durations }] }], in order.
 */

import { dayKey } from '@/components/ui/month-calendar';
import { isValidPackageHours } from '@/shared/payments/package-math';
import { computeSessionAmount } from '@/shared/payments/session-amount';

const MS_PER_MINUTE = 60_000;

export const HOUR_ORDERS = ['time', 'price', 'rating'];

/** Lengths someone offers, shortest first. */
export function durationsOf(slots) {
  const all = new Set(slots.flatMap((slot) => slot.options.flatMap((option) => option.durations)));
  return [...all].sort((a, b) => a - b);
}

/**
 * Days with at least one session of that length:
 * [{ key: 'YYYY-MM-DD', hours: [{ start, end, tutorIds }] }].
 */
export function daysOf(slots, minutes) {
  const byDay = new Map();
  for (const slot of slots) {
    const tutorIds = slot.options.filter(({ durations }) => durations.includes(minutes)).map(({ tutorId }) => tutorId);
    if (tutorIds.length === 0) continue;
    const start = new Date(slot.startTimestamp);
    const key = dayKey(start);
    if (!byDay.has(key)) byDay.set(key, { key, hours: [] });
    byDay.get(key).hours.push({ start, end: new Date(start.getTime() + minutes * MS_PER_MINUTE), tutorIds });
  }
  return [...byDay.values()];
}

/**
 * The packages that can start in this calendar, with only the hours of the
 * tutors who sell them; null when none of them has any. `hours` are the ones
 * chosen, null while the student wants a single session.
 *
 * @returns {{ slots: Array, hours: number|null }|null}
 */
export function packagesOf(slots, sellerIds, hours) {
  const sellers = new Set(sellerIds);
  const theirs = slots
    .map((slot) => ({ ...slot, options: slot.options.filter(({ tutorId }) => sellers.has(tutorId)) }))
    .filter(({ options }) => options.length > 0);
  if (theirs.length === 0) return null;
  return { slots: theirs, hours: isValidPackageHours(hours) ? hours : null };
}

/** What a session of that length costs with a tutor, by the rule of the charge; null without a price. */
export function sessionPrice(pricePerHour, minutes) {
  if (!(pricePerHour > 0)) return null;
  return computeSessionAmount({
    course: { basePrice: pricePerHour }, // already this tutor's own price
    startTimestamp: new Date(0),
    endTimestamp: new Date(minutes * MS_PER_MINUTE),
  });
}

const reviewsOf = (tutor) => (tutor.reviewCount > 0
  ? `here ${tutor.rating} ${tutor.reviewCount}`
  : tutor.overallReviewCount > 0 ? `elsewhere ${tutor.overallRating} ${tutor.overallReviewCount}` : 'none');

/**
 * Place of each tutor by rating. The server already sends them in that order;
 * those with the very same reviews share the place, so the hour decides.
 */
function ratingPlaces(tutors) {
  const places = new Map();
  let place = 0;
  tutors.forEach((tutor, index) => {
    if (index > 0 && reviewsOf(tutor) !== reviewsOf(tutors[index - 1])) place += 1;
    places.set(tutor.id, place);
  });
  return places;
}

/** The same tutors, those of the student's university first. */
export function universityFirst(tutors) {
  return [...tutors.filter((tutor) => tutor.sameUniversity), ...tutors.filter((tutor) => !tutor.sameUniversity)];
}

/**
 * The hours of a day with their tutors: [{ start, end, tutors }]. By `price` or
 * `rating` the hours go by their best tutor, and a tie by the nearest hour.
 *
 * Tutors of the student's university (`sameUniversity`) go first inside each
 * hour. When the student asks for a price or a rating, that rules and the
 * university only breaks a tie.
 */
export function orderHours(hours, tutors, order) {
  const places = ratingPlaces(tutors);
  const valueOf = order === 'price'
    ? (tutor) => (tutor.pricePerHour > 0 ? tutor.pricePerHour : Number.MAX_VALUE)
    : (tutor) => places.get(tutor.id);

  const byUniversity = (a, b) => Number(Boolean(b.sameUniversity)) - Number(Boolean(a.sameUniversity));
  const byValue = (a, b) => valueOf(a) - valueOf(b);
  const compare = order === 'time'
    ? (a, b) => byUniversity(a, b) || byValue(a, b)
    : (a, b) => byValue(a, b) || byUniversity(a, b);

  const listed = hours
    .map(({ start, end, tutorIds }) => {
      const ids = new Set(tutorIds);
      return { start, end, tutors: tutors.filter(({ id }) => ids.has(id)).sort(compare) };
    })
    .filter((hour) => hour.tutors.length > 0);

  return listed.sort((a, b) => (
    (order === 'time' ? 0 : valueOf(a.tutors[0]) - valueOf(b.tutors[0])) || a.start - b.start
  ));
}
