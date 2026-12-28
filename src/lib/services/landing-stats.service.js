/**
 * Landing Stats Service
 * Real figures for the public landing (nothing typed by hand). Which ones are
 * shown, and how they are rounded: src/shared/marketing/landing-figures.js.
 */

import * as landingStatsRepository from '../repositories/landing-stats.repository';
import { floorRating } from '@/shared/marketing/landing-figures';

/**
 * @returns {Promise<{ tutors: number, sessions: number, rating: number, reviews: number }>}
 *   `sessions`: tutoring sessions that already happened. `rating` out of 5, with one decimal, never rounded up.
 */
export async function getLandingStats() {
  const [tutors, sessions, reviews] = await Promise.all([
    landingStatsRepository.countTutors(),
    landingStatsRepository.countHeldSessions(),
    landingStatsRepository.reviewTotals(),
  ]);
  return { tutors, sessions, rating: floorRating(reviews.average), reviews: reviews.count };
}
