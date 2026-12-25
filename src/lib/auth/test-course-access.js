/**
 * Who may see the test courses (TEST123): only admins. The team uses them to
 * try the booking flow with real payments; students and tutors must not find
 * them in the catalogue, in a tutor's profile or by opening a link, nor pay for
 * one.
 */

import prisma from '../prisma';
import { isTestCourse } from '../repositories/metrics-exclusions';
import { tryAuthenticateRequest } from './middleware';

/**
 * Whether the request comes from an active admin. The role is read from the DB,
 * like in requireAdminUser, but a visitor is just "not an admin", never an error.
 * @param {Request} request
 * @returns {Promise<boolean>}
 */
export async function isAdminViewer(request) {
  const auth = await tryAuthenticateRequest(request);
  if (!auth?.sub) return false;
  const user = await prisma.user.findUnique({
    where: { id: auth.sub },
    select: { role: true, isActive: true },
  });
  return Boolean(user?.isActive) && user.role === 'ADMIN';
}

/**
 * Whether the course is a test course the caller must not see. The caller's role
 * is only looked up for test courses, so ordinary ones pay nothing for it.
 * @param {{ code?: string }|null} course
 * @param {Request} request
 * @returns {Promise<boolean>}
 */
export async function isCourseHiddenFrom(course, request) {
  return isTestCourse(course) && !(await isAdminViewer(request));
}
