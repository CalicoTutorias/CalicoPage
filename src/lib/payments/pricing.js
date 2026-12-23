/**
 * Server-side authoritative session pricing.
 *
 * The pure math lives in `session-amount.js` (client-safe). This module adds
 * the DB lookup so the API can resolve a booking's charge from its tutor, course
 * and timestamps, never trusting any client-supplied amount (a tampered request
 * could otherwise pay any amount). The pure helpers are re-exported so existing
 * `@/lib/payments/pricing` imports keep working.
 */

import { findCourseById, findTutorCourse } from '../repositories/academic.repository';
import {
  PricingError,
  pricePerHour,
  sessionDurationHours,
  computeSessionAmount,
} from '@/shared/payments/session-amount';
import { groupSurcharge, normalizeGroupSize } from '@/shared/sessions/group-session';

export { PricingError, pricePerHour, sessionDurationHours, computeSessionAmount };

/**
 * Resolve the server-authoritative amount for a booking. Loads the price per
 * hour of that tutor in that course (their own, or the recommended one) and
 * computes the charge from the session length. Never consults any client-supplied amount.
 *
 * `amount` is always the BASE price (price/hour × hours): it is what a coupon
 * discounts. A group booking adds `groupSurcharge` on top (10 % of the price
 * per hour per extra person per hour — src/shared/sessions/group-session.js);
 * `totalAmount` is the list price of the whole booking.
 *
 * @param {{ tutorId: string, courseId: string, startTimestamp: Date|string, endTimestamp: Date|string, groupSize?: number }} args
 * @returns {Promise<{ amount: number, pricePerHour: number, hours: number,
 *   groupSize: number, groupSurcharge: number, totalAmount: number }>}
 * @throws {PricingError} MISSING_COURSE | MISSING_TUTOR | COURSE_NOT_FOUND | NO_PRICE | BAD_INTERVAL
 */
export async function resolveSessionAmount({ tutorId, courseId, startTimestamp, endTimestamp, groupSize = 1 }) {
  if (!courseId) throw new PricingError('Missing courseId', 'MISSING_COURSE');
  // Never fall back to the recommended price because a caller forgot the tutor.
  if (!tutorId) throw new PricingError('Missing tutorId', 'MISSING_TUTOR');

  const [course, tutorCourse] = await Promise.all([findCourseById(courseId), findTutorCourse(tutorId, courseId)]);
  if (!course) throw new PricingError('Course not found', 'COURSE_NOT_FOUND');

  const perHour = pricePerHour(course, tutorCourse?.pricePerHour);
  const hours = sessionDurationHours(startTimestamp, endTimestamp);
  const amount = Math.round(perHour * hours);
  const size = normalizeGroupSize(groupSize);
  const surcharge = groupSurcharge({ groupSize: size, hours, pricePerHour: perHour });
  return {
    amount,
    pricePerHour: perHour,
    hours,
    groupSize: size,
    groupSurcharge: surcharge,
    totalAmount: amount + surcharge,
  };
}
