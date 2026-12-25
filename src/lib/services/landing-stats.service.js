/**
 * Landing Stats Service
 * Real figures for the public landing (nothing typed by hand).
 */

import * as landingStatsRepository from '../repositories/landing-stats.repository';

/**
 * @returns {Promise<{ students: number, tutors: number, courses: number, rating: number, reviews: number }>}
 *   `rating` out of 5, rounded to one decimal.
 */
export async function getLandingStats() {
  const [students, tutors, courses, reviews] = await Promise.all([
    landingStatsRepository.countStudentsHelped(),
    landingStatsRepository.countTutors(),
    landingStatsRepository.countCoursesWithTutor(),
    landingStatsRepository.reviewTotals(),
  ]);
  return {
    students,
    tutors,
    courses,
    rating: Math.round(reviews.average * 10) / 10,
    reviews: reviews.count,
  };
}
