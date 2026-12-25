/**
 * The figures on the public landing. Aggregates only, never a person, and
 * without the test courses (TEST123).
 */

import prisma from '../prisma';
import { countedSession, heldSession, METRICS_EXCLUDED_COURSE_CODES } from './metrics-exclusions';

const REAL_COURSE = { code: { notIn: METRICS_EXCLUDED_COURSE_CODES } };

/** Different people who had a tutoring session or a confirmed place in a review session that already ended. */
export async function countStudentsHelped() {
  const [row] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS total FROM (
      SELECT sp.student_id AS user_id
      FROM session_participants sp
      JOIN sessions s ON s.id = sp.session_id
      WHERE ${heldSession('s')} AND ${countedSession('s')}
      UNION
      SELECT r.user_id
      FROM event_registrations r
      JOIN events e ON e.id = r.event_id
      WHERE r.status = 'Confirmed' AND e.status <> 'Canceled' AND e.ends_at < NOW()
    ) people`;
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

/** Courses at least one of those tutors teaches. */
export async function countCoursesWithTutor() {
  return prisma.course.count({
    where: {
      ...REAL_COURSE,
      tutorCourses: {
        some: { status: 'Approved', tutor: { user: { isActive: true, isTutorApproved: true } } },
      },
    },
  });
}
