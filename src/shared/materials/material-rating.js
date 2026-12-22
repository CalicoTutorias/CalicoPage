/**
 * Rating of study material (F8.8): a student gives 1 to 5 stars to ALL the
 * material of one tutoring session or of one repaso, not to each file.
 * Client-safe: the stars in the page and the server's check share it.
 */

export const MATERIAL_RATING_MAX = 5;

/** True for a whole number of stars from 1 to MATERIAL_RATING_MAX. */
export function isMaterialRating(value) {
  return Number.isInteger(value) && value >= 1 && value <= MATERIAL_RATING_MAX;
}
