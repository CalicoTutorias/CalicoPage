/**
 * Tutor Onboarding Repository — the few facts that say which first steps a
 * tutor has done. Never returns the calendar tokens, only whether they exist.
 */

import prisma from '../prisma';
import { futureAvailabilityWhere } from '@/shared/availability/listing-visibility';

/**
 * @param {string} userId
 * @returns {Promise<object|null>} null when the user does not exist
 */
export async function findOnboardingFacts(userId) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      profilePictureUrl: true,
      googleCalendarCredential: { select: { revokedAt: true } },
      schedule: { select: { calendarSyncMode: true } },
      availabilities: { where: futureAvailabilityWhere(), select: { source: true } },
      tutorProfile: {
        select: {
          bio: true,
          llave: true,
          // A rejected request does not count: the tutor still has no course.
          tutorCourses: { where: { status: { not: 'Rejected' } }, select: { courseId: true }, take: 1 },
        },
      },
    },
  });
}
