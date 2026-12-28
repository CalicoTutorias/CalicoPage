/**
 * The figures on the public landing. Aggregates only, never a person, and
 * without the test courses (TEST123).
 */

import prisma from '../prisma';
import { countedSession, heldSession, METRICS_EXCLUDED_COURSE_CODES } from './metrics-exclusions';

const REAL_COURSE = { code: { notIn: METRICS_EXCLUDED_COURSE_CODES } };

/** Tutoring sessions that already happened. */
export async function countHeldSessions() {
  const [row] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS total FROM sessions s
    WHERE ${heldSession('s')} AND ${countedSession('s')}`;
  return Number(row?.total ?? 0);
}

/** Average and number of the ratings students have sent, of sessions and review sessions. */
export async function reviewTotals() {
  const result = await prisma.review.aggregate({
    where: {
      status: 'done',
      rating: { not: null },
      OR: [{ courseId: null }, { course: REAL_COURSE }],
    },
    _avg: { rating: true },
    _count: { rating: true },
  });
  return { average: Number(result._avg.rating ?? 0), count: result._count.rating ?? 0 };
}

/** Active tutors approved in at least one course. */
export async function countTutors() {
  return prisma.user.count({
    where: {
      isActive: true,
      isTutorApproved: true,
      tutorProfile: { tutorCourses: { some: { status: 'Approved', course: REAL_COURSE } } },
    },
  });
}
