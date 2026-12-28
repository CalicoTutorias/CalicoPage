/**
 * Which figures the landing shows and how they are rounded. Pure, the only
 * place with these minimums: below them a figure says more against Calico than
 * for it ("5.0 from 1 review"), so it is left out.
 */

export const LANDING_MINIMUMS = Object.freeze({ tutors: 10, reviews: 10 });

/**
 * Sessions held by December 2026, as counted by the team: the ones of the site
 * plus the ones arranged by hand, which the database does not have. The count of
 * the database takes over once it goes past this.
 */
export const SESSIONS_HELD_SO_FAR = 150;

/** Down to the ten: 47 → 40, shown as "40+". */
export function roundDownToTen(value) {
  return Math.floor(value / 10) * 10;
}

/** One decimal, never up: 4.79 → 4.7. */
export function floorRating(average) {
  // toFixed first: 4.6 * 10 may be 45.99999999999999.
  return Math.floor(Number((average * 10).toFixed(6))) / 10;
}

/**
 * @param {{ tutors?: number, rating?: number, reviews?: number, sessions?: number }|null} stats
 * @returns {Array<{ key: 'tutors'|'rating'|'sessions', value: number }>} only what reaches its minimum; none without `stats`
 */
export function landingFigures(stats) {
  if (!stats) return [];
  const { tutors = 0, rating = 0, reviews = 0, sessions = 0 } = stats;
  return [
    tutors >= LANDING_MINIMUMS.tutors && { key: 'tutors', value: roundDownToTen(tutors) },
    reviews >= LANDING_MINIMUMS.reviews && { key: 'rating', value: floorRating(rating) },
    { key: 'sessions', value: Math.max(SESSIONS_HELD_SO_FAR, roundDownToTen(sessions)) },
  ].filter(Boolean);
}
