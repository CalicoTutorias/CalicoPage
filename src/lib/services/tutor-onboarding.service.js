/**
 * Tutor Onboarding Service — first steps of an approved tutor (plan F9.4).
 *
 * The calendar step is left out when the tutor already published their hours by
 * hand: connecting it is only another way to publish them.
 *
 * The videos and the rules are steps only since the first semester restart
 * (semester-restart.service): until then a tutor sees the usual ones. The tutor
 * checks them off, and each restart makes them count again from zero.
 *
 * It only reads our own tables: the calendar counts as connected when there is
 * a credential Google has not rejected, without calling Google on every visit
 * to the tutor home.
 */

import * as repo from '../repositories/tutor-onboarding.repository';
import { findLastRestartAt, saveCheck } from '../repositories/semester-restart.repository';
import { evaluateTutorAvailabilityNotifications } from './course-notify.service';
import { AVAILABILITY_SOURCE_CALENDAR_SYNC, selectBookableBlocks } from '@/shared/availability/bookable-blocks';
import { hasProfilePhoto } from '@/shared/availability/listing-visibility';
import {
  ONBOARDING_STEP, ONBOARDING_STEPS, checksDoneSince, isOnboardingCheck,
} from '@/shared/tutors/onboarding';

const hasText = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * The first steps out of a tutor's facts. Pure.
 * @param {object} facts from the repository
 * @param {Date|null} restartedAt last semester restart: older checks do not count
 */
function buildOnboarding(facts, restartedAt) {
  const credential = facts.googleCalendarCredential;
  const connected = Boolean(credential) && !credential.revokedAt;
  const published = selectBookableBlocks(facts.availabilities, facts.schedule);
  const publishedByHand = published.some((b) => b.source !== AVAILABILITY_SOURCE_CALENDAR_SYNC);
  const calendarNeeded = connected || !publishedByHand;

  const done = {
    ...(restartedAt && checksDoneSince(facts.onboardingChecks, restartedAt)),
    [ONBOARDING_STEP.COURSES]: (facts.tutorProfile?.tutorCourses?.length ?? 0) > 0,
    [ONBOARDING_STEP.CALENDAR]: connected,
    [ONBOARDING_STEP.AVAILABILITY]: published.length > 0,
    [ONBOARDING_STEP.PHOTO]: hasProfilePhoto(facts.profilePictureUrl),
    [ONBOARDING_STEP.BIO]: hasText(facts.tutorProfile?.bio),
    [ONBOARDING_STEP.PAYOUT_KEY]: hasText(facts.tutorProfile?.llave),
  };

  return {
    steps: ONBOARDING_STEPS
      // Not in `done`: a video without a link, or a check before the first restart.
      .filter((id) => id in done && (id !== ONBOARDING_STEP.CALENDAR || calendarNeeded))
      .map((id) => ({ id, done: done[id] })),
    calendarNeedsReconnect: calendarNeeded && Boolean(credential?.revokedAt),
    restartedAt,
  };
}

/**
 * @param {string} tutorId
 * @returns {Promise<{
 *   steps: Array<{ id: string, done: boolean }>,
 *   calendarNeedsReconnect: boolean,
 *   restartedAt: Date|null,
 * }|null>} null when the user does not exist
 */
export async function getTutorOnboarding(tutorId) {
  const [facts, restartedAt] = await Promise.all([repo.findOnboardingFacts(tutorId), findLastRestartAt()]);
  return facts ? buildOnboarding(facts, restartedAt) : null;
}

/**
 * Every active tutor with the ids of the steps they are missing, for the admin.
 * @returns {Promise<Array<{ id: string, name: string, email: string, missing: string[] }>>}
 */
export async function listOnboardingProgress() {
  const [tutors, restartedAt] = await Promise.all([repo.findActiveTutorsFacts(), findLastRestartAt()]);
  return tutors.map(({ id, name, email, ...facts }) => ({
    id,
    name,
    email,
    missing: buildOnboarding(facts, restartedAt).steps.filter((step) => !step.done).map((step) => step.id),
  }));
}

/**
 * The tutor opened a video or read the rules. It may be the last thing that kept
 * them out of the search, so students waiting for their courses are told.
 * @throws INVALID_ITEM when it is not a step checked off by hand
 */
export async function checkOnboardingItem(tutorId, item) {
  if (!isOnboardingCheck(item)) {
    const err = new Error('Unknown onboarding item');
    err.code = 'INVALID_ITEM';
    throw err;
  }
  await saveCheck(tutorId, item);
  try {
    await evaluateTutorAvailabilityNotifications(tutorId);
  } catch (err) {
    console.error('[tutor-onboarding] Notify Me evaluation failed:', err.message);
  }
  return getTutorOnboarding(tutorId);
}
