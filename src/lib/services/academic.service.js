/**
 * Academic Service
 * Business logic for careers, courses, and tutor-course assignments.
 */

import * as academicRepository from '../repositories/academic.repository';
import { courseLabel } from '../repositories/course-label';
import * as userRepository from '../repositories/user.repository';
import * as notificationService from './notification.service';
import * as courseNotifyService from './course-notify.service';
import { sendCourseRequestNotification } from './email.service';
import * as tutorListingService from './tutor-listing.service';
import { isKnownUniversity } from '@/shared/universities/universities';
import { isTutorPriceAllowed, tutorPriceRange } from '@/shared/payments/tutor-price';

// ===== CAREERS =====

export async function getAllCareers() {
  return academicRepository.findAllCareers();
}

export async function getCareerById(id) {
  return academicRepository.findCareerById(id);
}

export async function getCareerByCode(code) {
  return academicRepository.findCareerByCode(code);
}

// ===== COURSES =====

/** `label`: the name with the career when another course is called the same. */
const withLabels = (courses) => Promise.all(courses.map(async (c) => ({ ...c, label: await courseLabel(c) })));

// `availableTutorCount` = tutores VISIBLES para estudiantes (misma regla que
// el listado de tutores: bloques a futuro + horas libres mínimas), para que una
// tarjeta nunca diga "1 tutor" cuando el buscador no muestra ninguno.
async function withAvailableTutorCounts(courses) {
  const counts = await tutorListingService.countListedTutorsForCourses(courses.map((c) => c.id));
  return courses.map((course) => ({
    ...course,
    availableTutorCount: counts.get(course.id) ?? 0,
  }));
}

/** The same count plus `priceFrom`: the lowest price per hour among those tutors, null without any. */
async function withListedTutors(courses) {
  const summaries = await tutorListingService.summarizeListedTutorsForCourses(courses.map((c) => c.id));
  return courses.map((course) => ({
    ...course,
    availableTutorCount: summaries.get(course.id)?.count ?? 0,
    priceFrom: summaries.get(course.id)?.priceFrom ?? null,
  }));
}

/** A tutor's course rows, each course with the same `availableTutorCount` the course cards show. */
export async function addAvailableTutorCounts(tutorCourses) {
  const courses = await withAvailableTutorCounts(tutorCourses.map((tc) => tc.course));
  return tutorCourses.map((tc, i) => ({ ...tc, course: courses[i] }));
}

/** The catalogue. `includeTest` adds the test courses, which only admins may see. */
export async function getAllCourses(limit, { includeTest = false } = {}) {
  const courses = await academicRepository.findAllCourses(limit, { includeTest });
  return withLabels(await withListedTutors(courses));
}

/**
 * Ids of the courses that a visible tutor of the user's own university teaches:
 * the ones that go first for them. Empty when they chose none.
 */
export async function getCourseIdsFromUniversityOf(userId) {
  const university = await userRepository.findUniversity(userId);
  if (!isKnownUniversity(university)) return [];
  const pairs = await academicRepository.findCoursesTaughtFromUniversity(university, userId);
  const listed = await tutorListingService.getListedTutorIds(pairs.map(({ tutorId }) => tutorId));
  return [...new Set(pairs.filter(({ tutorId }) => listed.has(tutorId)).map(({ courseId }) => courseId))];
}

export async function getCourseById(id) {
  const course = await academicRepository.findCourseById(id);
  if (!course) return null;
  const [enriched] = await withLabels(await withAvailableTutorCounts([course]));
  return enriched;
}

export async function getCourseCode(id) {
  return academicRepository.findCourseCode(id);
}

export async function getCourseByCode(code) {
  const course = await academicRepository.findCourseByCode(code);
  if (!course) return null;
  const [enriched] = await withLabels(await withAvailableTutorCounts([course]));
  return enriched;
}

export async function createCourse(data) {
  return academicRepository.createCourse(data);
}

// ===== TUTOR COURSES =====

/** A tutor's offered courses, with public fields only. */
export async function getPublicTutorCourses(tutorId, limit = 50) {
  return academicRepository.findPublicTutorCourses(tutorId, limit);
}

export async function getTutorCoursesByStatus(tutorId, status, limit = 50) {
  return academicRepository.findTutorCoursesByStatus(tutorId, status, limit);
}

export async function getTutorsForCourse(courseId, limit = 50) {
  return academicRepository.findTutorsForCourse(courseId, limit);
}

/**
 * Tutor (existing) requests one or more new courses.
 * All courses are created as Pending. An admin notification email is fired.
 *
 * @param {string} tutorId
 * @param {Array<{ courseId: string, experience?: string, workSampleUrl?: string }>} courses
 * @param {boolean} isExistingTutor - true when the tutor is already approved
 */
export async function requestCourses(tutorId, courses, isExistingTutor = false) {
  const tutorCourses = await academicRepository.addTutorCourses(tutorId, courses);

  const [tutor, courseRecords] = await Promise.all([
    userRepository.findById(tutorId),
    Promise.all(tutorCourses.map((tc) => tc.course)),
  ]);

  const courseRequests = await Promise.all(tutorCourses.map(async (tc) => ({
    courseId: tc.courseId,
    courseName: await courseLabel(tc.course),
    workSampleUrl: tc.workSampleUrl || null,
  })));

  try {
    await sendCourseRequestNotification(
      { id: tutorId, name: tutor.name, email: tutor.email },
      courseRequests,
      isExistingTutor,
    );
  } catch (err) {
    console.error('[AcademicService] Admin course-request email failed:', err.message);
  }

  return tutorCourses;
}

export async function addTutorCourse(tutorId, courseId, { experience, workSampleUrl } = {}) {
  return academicRepository.addTutorCourse(tutorId, courseId, { experience, workSampleUrl });
}

/**
 * Admin approves a pending tutor course.
 */
export async function approveTutorCourse(tutorId, courseId) {
  const updated = await academicRepository.updateTutorCourseStatus(tutorId, courseId, 'Approved');
  try {
    await courseNotifyService.notifyPendingSubscribersForCourse(courseId);
  } catch (err) {
    console.error('[AcademicService] Notify Me evaluation failed after course approval:', err.message);
  }

  // Get course name and notify tutor
  try {
    const course = await academicRepository.findCourseById(courseId);
    if (course) {
      await notificationService.notifyCourseApproved(tutorId, await courseLabel(course));
    }
  } catch (err) {
    console.warn(`Failed to send course approval notification: ${err.message}`);
  }
  
  return updated;
}

/**
 * Admin rejects a pending tutor course.
 */
export async function rejectTutorCourse(tutorId, courseId) {
  const updated = await academicRepository.updateTutorCourseStatus(tutorId, courseId, 'Rejected');
  
  // Get course name and notify tutor (fire-and-forget)
  try {
    const course = await academicRepository.findCourseById(courseId);
    if (course) {
      await notificationService.notifyCourseRejected(tutorId, await courseLabel(course));
    }
  } catch (err) {
    console.warn(`Failed to send course rejection notification: ${err.message}`);
  }
  
  return updated;
}

export async function updateTutorCourseStatus(tutorId, courseId, status) {
  return academicRepository.updateTutorCourseStatus(tutorId, courseId, status);
}

function tutorCourseError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Only `from` → `to`, so a tutor can never approve themselves: resuming works on
 * a Paused row and nothing else. Being already in `to` is fine (double click,
 * second tab).
 * @throws NOT_FOUND | INVALID_STATE
 */
async function moveTutorCourse(tutorId, courseId, from, to) {
  const moved = await academicRepository.moveTutorCourseStatus(tutorId, courseId, from, to);
  const tutorCourse = await academicRepository.findTutorCourse(tutorId, courseId);
  if (!tutorCourse) throw tutorCourseError('Esta materia no está en tu catálogo', 'NOT_FOUND');
  if (!moved && tutorCourse.status !== to) {
    throw tutorCourseError(`Una materia en estado ${tutorCourse.status} no se puede cambiar a ${to}`, 'INVALID_STATE');
  }
  return { tutorCourse, moved };
}

/**
 * The tutor stops offering a course they were approved for: students no longer
 * find it and cannot book it. Sessions already scheduled stay as they are.
 */
export async function pauseTutorCourse(tutorId, courseId) {
  const { tutorCourse } = await moveTutorCourse(tutorId, courseId, 'Approved', 'Paused');
  return tutorCourse;
}

/** The tutor offers a paused course again, with no admin involved. */
export async function resumeTutorCourse(tutorId, courseId) {
  const { tutorCourse, moved } = await moveTutorCourse(tutorId, courseId, 'Paused', 'Approved');
  if (moved) {
    try {
      await courseNotifyService.notifyPendingSubscribersForCourse(courseId);
    } catch (err) {
      console.error('[AcademicService] Notify Me evaluation failed after resuming a course:', err.message);
    }
  }
  return tutorCourse;
}

/**
 * The tutor sets what they charge per hour in a course, within the range around
 * its recommended price (src/shared/payments/tutor-price.js). `null` goes back
 * to the recommended price, and so does typing exactly that price: it then
 * follows it if Calico changes it. Sessions and packages already paid keep
 * their price.
 * @param {number|null} pricePerHour  whole COP
 * @throws NOT_FOUND | INVALID_STATE | NO_PRICE | PRICE_OUT_OF_RANGE (with `range`)
 */
export async function setTutorCoursePrice(tutorId, courseId, pricePerHour) {
  const course = await academicRepository.findCourseById(courseId);
  if (!course) throw tutorCourseError('Esta materia no está en tu catálogo', 'NOT_FOUND');

  let own = null;
  if (pricePerHour !== null) {
    const range = tutorPriceRange(course.basePrice);
    if (!range) throw tutorCourseError('Esta materia no tiene precio recomendado', 'NO_PRICE');
    if (!isTutorPriceAllowed(pricePerHour, course.basePrice)) {
      const err = tutorCourseError(`El precio debe estar entre ${range.min} y ${range.max}`, 'PRICE_OUT_OF_RANGE');
      err.range = range;
      throw err;
    }
    if (pricePerHour !== range.recommended) own = pricePerHour;
  }

  const saved = await academicRepository.setTutorCoursePrice(tutorId, courseId, own);
  const tutorCourse = await academicRepository.findTutorCourse(tutorId, courseId);
  if (!tutorCourse) throw tutorCourseError('Esta materia no está en tu catálogo', 'NOT_FOUND');
  if (!saved) throw tutorCourseError('Solo puedes poner precio en una materia aprobada', 'INVALID_STATE');
  return tutorCourse;
}

export async function removeTutorCourse(tutorId, courseId) {
  return academicRepository.removeTutorCourse(tutorId, courseId);
}

/**
 * Solicitudes de materia pendientes de tutores ya aprobados, cada una con
 * cuántos estudiantes esperan esa materia en «Avísame» (para priorizar las
 * que cubren demanda).
 */
export async function getAllPendingCourseRequests() {
  const [rows, demand] = await Promise.all([
    academicRepository.findAllPendingCourseRequests(),
    courseNotifyService.getRecruitmentDemand(),
  ]);
  const demandByCourse = new Map(demand.map((d) => [d.courseId, d]));

  return rows
    .map((r) => {
      const d = demandByCourse.get(r.courseId);
      return {
        tutorId: r.tutorId,
        tutorName: r.tutor?.user?.name ?? null,
        tutorEmail: r.tutor?.user?.email ?? null,
        tutorActive: r.tutor?.user?.isActive ?? true,
        courseId: r.courseId,
        courseCode: r.course?.code ?? null,
        courseName: r.course?.name ?? null,
        experience: r.experience ?? null,
        workSampleUrl: r.workSampleUrl ?? null,
        waitingStudents: d?.waiting ?? 0,
        courseNeedsTutor: d?.needsTutor ?? false,
      };
    })
    .sort((a, b) => b.waitingStudents - a.waitingStudents);
}
