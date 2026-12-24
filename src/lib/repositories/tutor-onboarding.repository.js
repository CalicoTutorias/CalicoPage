/**
 * Tutor Onboarding Repository — the few facts that say which first steps a
 * tutor has done. Never returns the calendar tokens, only whether they exist.
 */

import prisma from '../prisma';
import { futureAvailabilityWhere } from '@/shared/availability/listing-visibility';

const factsSelect = () => ({
  profilePictureUrl: true,
  googleCalendarCredential: { select: { revokedAt: true } },
  schedule: { select: { calendarSyncMode: true } },
  availabilities: { where: futureAvailabilityWhere(), select: { source: true } },
  onboardingChecks: { select: { item: true, doneAt: true } },
  tutorProfile: {
    select: {
      bio: true,
      llave: true,
      // A rejected request does not count: the tutor still has no course.
      tutorCourses: { where: { status: { not: 'Rejected' } }, select: { courseId: true }, take: 1 },
    },
  },
});

/**
 * @param {string} userId
 * @returns {Promise<object|null>} null when the user does not exist
 */
export async function findOnboardingFacts(userId) {
  return prisma.user.findUnique({ where: { id: userId }, select: factsSelect() });
}

/** The same facts for every active tutor, by name. */
export async function findActiveTutorsFacts() {
  return prisma.user.findMany({
    where: { isTutorApproved: true, isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, email: true, ...factsSelect() },
  });
}
