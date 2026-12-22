/**
 * Tutor Onboarding Service — first steps of an approved tutor (plan F9.4).
 *
 * The calendar step is left out when the tutor already published their hours by
 * hand: connecting it is only another way to publish them.
 *
 * It only reads our own tables: the calendar counts as connected when there is
 * a credential Google has not rejected, without calling Google on every visit
 * to the tutor home.
 */

import * as repo from '../repositories/tutor-onboarding.repository';
import { AVAILABILITY_SOURCE_CALENDAR_SYNC, selectBookableBlocks } from '@/shared/availability/bookable-blocks';
import { hasProfilePhoto } from '@/shared/availability/listing-visibility';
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
  const connected = Boolean(credential) && !credential.revokedAt;
  const published = selectBookableBlocks(facts.availabilities, facts.schedule);
  const publishedByHand = published.some((b) => b.source !== AVAILABILITY_SOURCE_CALENDAR_SYNC);
  const calendarNeeded = connected || !publishedByHand;

  const done = {
    [ONBOARDING_STEP.COURSES]: (facts.tutorProfile?.tutorCourses?.length ?? 0) > 0,
    [ONBOARDING_STEP.CALENDAR]: connected,
    [ONBOARDING_STEP.AVAILABILITY]: published.length > 0,
    [ONBOARDING_STEP.PHOTO]: hasProfilePhoto(facts.profilePictureUrl),
    [ONBOARDING_STEP.BIO]: hasText(facts.tutorProfile?.bio),
    [ONBOARDING_STEP.PAYOUT_KEY]: hasText(facts.tutorProfile?.llave),
  };

  return {
    steps: ONBOARDING_STEPS
      .filter((id) => id !== ONBOARDING_STEP.CALENDAR || calendarNeeded)
      .map((id) => ({ id, done: done[id] })),
    calendarNeedsReconnect: calendarNeeded && Boolean(credential?.revokedAt),
  };
}
