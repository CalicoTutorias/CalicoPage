/**
 * TutorApplication Service
 * Business logic for tutor application submissions.
 */

import * as tutorApplicationRepository from '../repositories/tutor-application.repository';
import * as userRepository from '../repositories/user.repository';
import { sendTutorApplicationNotification } from './email.service';
import prisma from '../prisma';
import { applicationError, confirmGrades } from './tutor-grades.service';
import { bogotaDayToInstant } from '@/shared/metrics/period';
import { coursesMissingVideo } from '@/shared/tutors/interview';

const PREFERRED_METHOD_LABELS = { WA: 'WhatsApp', call: 'Llamada', email: 'Email' };

/**
 * Submit a new tutor application for a user.
 * - Rejects if the user already has a Pending application, if the grades were
 *   not uploaded or if a course of the hardest level has no video link.
 * - Persists the application and creates tutor_courses records with experience.
 * - Fires an admin email notification (email failure does NOT rollback the DB insert).
 *
 * @param {number} userId
 * @param {{ reasonsToTeach: string, courses: {courseId: string, experience?: string, workSampleUrl?: string}[], contactInfo: object, gradesS3Key: string, monitoringExperience?: string }} data
 * @returns {Promise<Object>} The created application
 * @throws {Error} If a pending application already exists
 */
export async function submitApplication(userId, data) {
  console.log('[submitApplication] Starting with userId:', userId);
  
  const existing = await tutorApplicationRepository.findPendingByUserId(userId);
  if (existing) {
    const err = new Error('Ya tienes una solicitud en revisión.');
    err.code = 'ALREADY_PENDING';
    throw err;
  }

  const courseIds = data.courses.map((c) => c.courseId);
  const courses = await prisma.course.findMany({
    where: { id: { in: courseIds } },
    select: { id: true, name: true, complexity: true },
  });
  if (courses.length !== new Set(courseIds).size) throw applicationError('COURSE_NOT_FOUND');
  const videoOf = new Map(data.courses.map((c) => [c.courseId, c.workSampleUrl]));
  const withoutVideo = coursesMissingVideo(courses, (id) => videoOf.get(id));
  if (withoutVideo.length > 0) throw applicationError('VIDEO_REQUIRED', { courseIds: withoutVideo });
  const gradesS3Key = await confirmGrades(userId, data.gradesS3Key);

  // Overwrite the user's stored phone with the one provided in the
  // application, so we keep a single source of truth on `users.phone_number`
  // (no separate WA column on the application form).
  if (data.contactInfo?.phone) {
    console.log('[submitApplication] Updating user phone...');
    try {
      await userRepository.update(userId, { phoneNumber: data.contactInfo.phone });
    } catch (err) {
      if (err.code === 'P2002') throw applicationError('PHONE_IN_USE'); // someone else's account has it
      console.error('[submitApplication] Error updating user phone:', err.message);
      throw new Error(`Error actualizando teléfono del usuario: ${err.message}`);
    }
  }

  console.log('[submitApplication] Creating application with courses:', courseIds);

  // Use transaction to ensure atomicity: create application, delete old tutor_courses, insert new ones
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      console.log('[submitApplication] Transaction started');
      
      // 0. Ensure TutorProfile exists (required for tutor_courses foreign key)
      console.log('[submitApplication] Checking/creating TutorProfile...');
      const existingProfile = await tx.tutorProfile.findUnique({
        where: { userId },
      });
      
      if (!existingProfile) {
        console.log('[submitApplication] TutorProfile not found, creating...');
        await tx.tutorProfile.create({
          data: {
            userId,
            schoolEmail: `tutor-${userId}@calico.local`, // Placeholder email
          },
        });
        console.log('[submitApplication] TutorProfile created successfully');
      } else {
        console.log('[submitApplication] TutorProfile already exists');
      }
      
      // 1. Create TutorApplication record
      console.log('[submitApplication] Creating TutorApplication record...');
      const application = await tx.tutorApplication.create({
        data: {
          userId,
          reasonsToTeach: data.reasonsToTeach,
          subjects: courseIds, // Store course IDs in subjects for compatibility
          contactInfo: data.contactInfo, // Store contact info as JSON
          gradesS3Key,
          monitoringExperience: data.monitoringExperience || null,
          status: 'Pending',
        },
      });
      console.log('[submitApplication] TutorApplication created:', application.id);

      // 2. Delete existing tutor_courses records for this user (replacement behavior)
      console.log('[submitApplication] Deleting existing tutor_courses...');
      await tx.tutorCourse.deleteMany({
        where: { tutorId: userId },
      });
      console.log('[submitApplication] Old tutor_courses deleted');

      // 3. Create new tutor_courses records with experience data
      console.log('[submitApplication] Creating tutor_courses records...');
      const tutorCoursesData = data.courses.map((course) => ({
        tutorId: userId,
        courseId: course.courseId,
        experience: course.experience?.trim() || null,
        workSampleUrl: course.workSampleUrl || null,
        status: 'Pending',
      }));
      
      console.log('[submitApplication] tutor_courses data:', tutorCoursesData);
      await tx.tutorCourse.createMany({
        data: tutorCoursesData,
      });
      console.log('[submitApplication] tutor_courses created successfully');

      return application;
    });
  } catch (err) {
    console.error('[submitApplication] Transaction error:', {
      message: err.message,
      code: err.code,
      meta: err.meta,
    });
    throw err;
  }

  // Fire-and-forget: log on failure but do NOT rollback the saved application
  console.log('[submitApplication] Fetching user for email...');
  const user = await userRepository.findById(userId);

  console.log('[submitApplication] Sending email notification...');
  const subjectNames = courses.map((c) => c.name).join(', ') || courseIds.join(', ');
  const methodLabel = PREFERRED_METHOD_LABELS[data.contactInfo.preferredMethod] ?? data.contactInfo.preferredMethod;
  const llavePart = data.contactInfo.llave ? ` · Llave: ${data.contactInfo.llave}` : '';
  const contactLabel = `${data.contactInfo.phone} (${methodLabel})${llavePart}`;

  sendTutorApplicationNotification(
    { name: user.name, email: user.email },
    { reasonsToTeach: data.reasonsToTeach, subjects: subjectNames, contactInfo: contactLabel },
  ).catch((err) => {
    console.error('[TutorApplicationService] Admin email notification failed:', err.message);
  });

  console.log('[submitApplication] Completed successfully');
  return result;
}

/**
 * Get the latest application for a user (any status).
 * @param {number} userId
 * @returns {Promise<Object|null>}
 */
export async function getLatestApplication(userId) {
  return tutorApplicationRepository.findLatestByUserId(userId);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Applications of any status, latest first, with their courses resolved.
 * `from` / `to` are Bogotá days ("YYYY-MM-DD") of submission, both inclusive.
 * The grades and the videos are only flags here (an admin opens them), and the
 * payout key stored with the contact is never returned.
 * @param {{ status?: string, from?: string, to?: string, limit: number, offset: number }} query
 */
export async function listApplications({ status, from, to, limit, offset }) {
  const { items, total } = await tutorApplicationRepository.findPage({
    status,
    from: from ? bogotaDayToInstant(from) : null,
    to: to ? new Date(bogotaDayToInstant(to).getTime() + DAY_MS) : null,
    limit,
    offset,
  });
  const courseIds = [...new Set(items.flatMap((a) => a.subjects))];
  const courses = courseIds.length ? await tutorApplicationRepository.findCoursesByIds(courseIds) : [];
  const courseById = new Map(courses.map((c) => [c.id, c]));

  return {
    items: items.map(({ user, subjects, gradesS3Key, contactInfo, ...application }) => {
      const isLatest = user.tutorApplications[0]?.id === application.id;
      const answers = new Map((isLatest ? user.tutorProfile?.tutorCourses ?? [] : []).map((tc) => [tc.courseId, tc]));
      return {
        ...application,
        hasGrades: Boolean(gradesS3Key),
        applicant: {
          id: user.id,
          name: user.name,
          email: user.email,
          // The account has the current number; the application, the one typed then.
          phone: user.phoneNumber ?? contactInfo?.phone ?? null,
          career: user.career,
        },
        courses: subjects.map((id) => ({
          ...(courseById.get(id) ?? { id, code: null, name: id }),
          experience: answers.get(id)?.experience ?? null,
          hasVideo: Boolean(answers.get(id)?.workSampleUrl),
        })),
      };
    }),
    total,
    limit,
    offset,
  };
}
