/**
 * TutorApplication Repository
 * Handles all database operations for tutor application data.
 */

import prisma from '../prisma';

/**
 * Create a new tutor application.
 * @param {Object} data - { userId, reasonsToTeach, subjects, contactInfo, status? }
 * @returns {Promise<Object>}
 */
export async function create(data) {
  return prisma.tutorApplication.create({ data });
}

/**
 * Find the most recent application for a user.
 * @param {number} userId
 * @returns {Promise<Object|null>}
 */
export async function findLatestByUserId(userId) {
  return prisma.tutorApplication.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Find an active (Pending) application for a user.
 * @param {number} userId
 * @returns {Promise<Object|null>}
 */
export async function findPendingByUserId(userId) {
  return prisma.tutorApplication.findFirst({
    where: { userId, status: 'Pending' },
  });
}

/**
 * Update the status of an application.
 * @param {string} id - Application UUID
 * @param {'Pending'|'Approved'|'Rejected'} status
 * @returns {Promise<Object>}
 */
export async function updateStatus(id, status) {
  return prisma.tutorApplication.update({
    where: { id },
    data: { status },
  });
}

/**
 * A page of applications, latest first, with what the applicant wrote about
 * each course. `tutor_courses` is replaced on every submission, so those texts
 * belong to the applicant's latest application only (`user.tutorApplications`
 * carries its id).
 * @param {{ status?: string, from?: Date|null, to?: Date|null, limit: number, offset: number }} filters `to` exclusive
 * @returns {Promise<{ items: Object[], total: number }>}
 */
export async function findPage({ status, from, to, limit, offset }) {
  const where = {
    ...(status ? { status } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.tutorApplication.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      skip: offset,
      select: {
        id: true,
        status: true,
        createdAt: true,
        reviewedAt: true,
        reasonsToTeach: true,
        monitoringExperience: true,
        gradesS3Key: true,
        subjects: true,
        contactInfo: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phoneNumber: true,
            career: { select: { id: true, code: true, name: true } },
            tutorApplications: { select: { id: true }, orderBy: { createdAt: 'desc' }, take: 1 },
            tutorProfile: {
              select: { tutorCourses: { select: { courseId: true, experience: true, workSampleUrl: true } } },
            },
          },
        },
      },
    }),
    prisma.tutorApplication.count({ where }),
  ]);
  return { items, total };
}

/** Code and name of the courses of some applications (`subjects` holds their ids). */
export async function findCoursesByIds(ids) {
  return prisma.course.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } });
}
