/**
 * Landing Example Service
 * One tutoring session anybody could book right now, for the public landing.
 * The hour, the tutor and the price come from the course's joint availability,
 * the same one the booking page shows: nothing is worked out here.
 */

import * as academicService from './academic.service';
import { getCourseAvailability } from './course-availability.service';
import { isTestCourse } from '../repositories/metrics-exclusions';
import { DEFAULT_SESSION_MINUTES } from '@/shared/sessions/session-duration';

/** Courses looked at before giving up: each one costs a few queries. */
const MAX_COURSES = 3;

const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0];

/** The first hour of the best placed tutor who has one: `tutors` and `slots` come sorted. */
function firstOffer({ tutors, slots }) {
  for (const tutor of tutors) {
    if (!firstName(tutor.name) || !(tutor.pricePerHour > 0)) continue;
    const slot = slots.find(({ options }) =>
      options.some(({ tutorId, durations }) => tutorId === tutor.id && durations.includes(DEFAULT_SESSION_MINUTES)));
    if (slot) return { tutor, slot };
  }
  return null;
}

/**
 * @returns {Promise<null | {
 *   course: { id: string, name: string, code: string, career: { name: string }|null },
 *   tutor: { firstName: string, photoUrl: string|null, rating: number, reviewCount: number },
 *   startTimestamp: string, durationMinutes: number, price: number,
 * }>} null when nobody has a free hour. Of the tutor, only what is listed here: it is public.
 */
export async function getLandingExample() {
  const courses = (await academicService.getAllCourses())
    .filter((course) => course.availableTutorCount > 0 && !isTestCourse(course))
    .sort((a, b) => b.availableTutorCount - a.availableTutorCount)
    .slice(0, MAX_COURSES);

  for (const course of courses) {
    const offer = firstOffer(await getCourseAvailability(course.id));
    if (!offer) continue;
    const { tutor, slot } = offer;
    // Reviews in this course when there are any; otherwise the ones in all of them.
    const reviewed = tutor.reviewCount > 0;
    return {
      course: {
        id: course.id,
        name: course.name,
        code: course.code,
        career: course.career ? { name: course.career.name } : null,
      },
      tutor: {
        firstName: firstName(tutor.name),
        photoUrl: tutor.profilePictureUrl,
        rating: reviewed ? tutor.rating : tutor.overallRating,
        reviewCount: reviewed ? tutor.reviewCount : tutor.overallReviewCount,
      },
      startTimestamp: slot.startTimestamp,
      durationMinutes: DEFAULT_SESSION_MINUTES,
      // One hour, so the price per hour is the price.
      price: tutor.pricePerHour,
    };
  }
  return null;
}
