/**
 * Tutor Onboarding Service — first steps of an approved tutor (plan F9.4).
 *
 * It only reads our own tables: the calendar counts as connected when there is
 * a credential Google has not rejected, without calling Google on every visit
 * to the tutor home.
 */

import * as repo from '../repositories/tutor-onboarding.repository';
import { hasBookableFutureBlocks, hasProfilePhoto } from '@/shared/availability/listing-visibility';
import { ONBOARDING_STEP, ONBOARDING_STEPS } from '@/shared/tutors/onboarding';

const hasText = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * @param {string} tutorId
 * @returns {Promise<{
 *   steps: Array<{ id: string, done: boolean }>,
 *   calendarNeedsReconnect: boolean,
 * }|null>} null when the user does not exist
 */
export async function getTutorOnboarding(tutorId) {
  const facts = await repo.findOnboardingFacts(tutorId);
  if (!facts) return null;

  const credential = facts.googleCalendarCredential;
  const done = {
    [ONBOARDING_STEP.COURSES]: (facts.tutorProfile?.tutorCourses?.length ?? 0) > 0,
    [ONBOARDING_STEP.CALENDAR]: Boolean(credential) && !credential.revokedAt,
    [ONBOARDING_STEP.AVAILABILITY]: hasBookableFutureBlocks(facts.availabilities, facts.schedule),
    [ONBOARDING_STEP.PHOTO]: hasProfilePhoto(facts.profilePictureUrl),
    [ONBOARDING_STEP.BIO]: hasText(facts.tutorProfile?.bio),
    [ONBOARDING_STEP.PAYOUT_KEY]: hasText(facts.tutorProfile?.llave),
  };

  return {
    steps: ONBOARDING_STEPS.map((id) => ({ id, done: done[id] })),
    calendarNeedsReconnect: Boolean(credential?.revokedAt),
  };
}
