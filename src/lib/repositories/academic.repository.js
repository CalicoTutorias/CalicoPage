/**
 * Academic Repository
 * Handles database operations for Careers, Courses, TutorCourses, and CoursePrices
 */

import prisma from '../prisma';
import { Prisma } from '../../generated/prisma';
import { METRICS_EXCLUDED_COURSE_CODES } from './metrics-exclusions';
import { acceptsPackages } from '@/shared/payments/package-math';
import { tutorPricePerHour } from '@/shared/payments/tutor-price';

// ===== CAREERS =====

export async function findAllCareers() {
  return prisma.career.findMany({
    orderBy: { name: 'asc' },
  });
}

export async function findCareerById(id) {
  return prisma.career.findUnique({
    where: { id },
  });
}

export async function findCareerByCode(code) {
  return prisma.career.findUnique({
    where: { code },
  });
}

// ===== COURSES =====

const COURSE_INCLUDE = {
  _count: {
    select: {
      tutorCourses: {
        where: {
          status: 'Approved',
          tutor: { user: { isTutorApproved: true } },
        },
      },
    },
  },
  career: { select: { id: true, code: true, name: true } },
};

// `availableTutorCount` (tutores VISIBLES para estudiantes) no se calcula
// aquí: depende de las horas libres del semáforo, que es lógica de servicio.
// Lo añade `academic.service` con `tutor-listing.service`.
function withApprovedTutorCount(course) {
  return {
    ...course,
    approvedTutorCount: course._count?.tutorCourses ?? 0,
  };
}

// Sin `limit` devuelve el catálogo completo: la búsqueda de materias corre en
// el cliente (Fuse) y un corte aquí esconde cursos del buscador.
// Las materias de prueba (TEST123) quedan fuera salvo que se pidan: solo las
// ven los administradores.
export async function findAllCourses(limit, { includeTest = false } = {}) {
  const courses = await prisma.course.findMany({
    ...(includeTest ? {} : { where: { code: { notIn: METRICS_EXCLUDED_COURSE_CODES } } }),
    ...(limit ? { take: limit } : {}),
    orderBy: { name: 'asc' },
    include: COURSE_INCLUDE,
  });

  return courses.map(withApprovedTutorCount);
}

/** Only the code: enough to tell whether it is a test course. */
export async function findCourseCode(id) {
  return prisma.course.findUnique({ where: { id }, select: { code: true } });
}

export async function findCourseById(id) {
  const course = await prisma.course.findUnique({
    where: { id },
    include: COURSE_INCLUDE,
  });
  return course ? withApprovedTutorCount(course) : null;
}

export async function findCourseByCode(code) {
  const course = await prisma.course.findUnique({
    where: { code },
    include: COURSE_INCLUDE,
  });
  return course ? withApprovedTutorCount(course) : null;
}

// ===== ADMIN COURSE LISTING =====

// Pliegue de tildes compartido entre JS y SQL para que "calculo" encuentre
// "Cálculo". Las dos cadenas deben tener la misma longitud (translate()).
const ACCENTED_CHARS = 'áéíóúüñàèìòùâêîôûç';
const PLAIN_CHARS = 'aeiouunaeiouaeiouc';

export function foldSearchText(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

/**
 * Página del catálogo para el admin, filtrada y paginada en la base: busca en
 * código, nombre y aliases (sin distinguir mayúsculas ni tildes) y solo trae
 * los cursos de la página pedida.
 *
 * @param {{ search?: string, limit: number, offset: number }} args
 * @returns {Promise<{ courses: object[], total: number }>}
 */
export async function findCoursesPageForAdmin({ search, limit, offset }) {
  const term = foldSearchText(search);
  const where = term
    ? Prisma.sql`WHERE translate(
        lower(c.code || ' ' || c.name || ' ' || array_to_string(c.aliases, ' ')),
        ${ACCENTED_CHARS}, ${PLAIN_CHARS}
      ) LIKE ${`%${escapeLikePattern(term)}%`}`
    : Prisma.empty;

  const [countRows, idRows] = await Promise.all([
    prisma.$queryRaw`SELECT COUNT(*)::int AS total FROM courses c ${where}`,
    prisma.$queryRaw`
      SELECT c.id FROM courses c ${where}
      ORDER BY c.name ASC, c.code ASC
      LIMIT ${limit} OFFSET ${offset}`,
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const ids = idRows.map((row) => row.id);
  if (ids.length === 0) return { courses: [], total };

  const rows = await prisma.course.findMany({
    where: { id: { in: ids } },
    include: COURSE_INCLUDE,
  });
  const byId = new Map(rows.map((course) => [course.id, withApprovedTutorCount(course)]));
  return { courses: ids.map((id) => byId.get(id)).filter(Boolean), total };
}

export async function createCourse(data) {
  return prisma.course.create({
    data: {
      code: data.code,
      name: data.name,
      complexity: data.complexity,
      basePrice: data.basePrice,
      careerId: data.careerId,
      ...(Array.isArray(data.aliases) && { aliases: data.aliases }),
    },
    include: COURSE_INCLUDE,
  });
}

// ===== TUTOR COURSES =====

const TUTOR_COURSE_INCLUDE = {
  course: true,
};

/**
 * The courses a tutor offers today, as anyone may see them (no login needed).
 * An explicit whitelist: the whole row carries the tutor's application video
 * and the requests under review or rejected.
 */
export async function findPublicTutorCourses(tutorId, limit = 50) {
  return prisma.tutorCourse.findMany({
    where: { tutorId, status: 'Approved' },
    select: {
      courseId: true,
      experience: true,
      pricePerHour: true,
      status: true,
      course: { select: { id: true, name: true, code: true, basePrice: true, complexity: true, careerId: true } },
    },
    take: limit,
  });
}

/** Courses offered today by the tutors who chose that university, except `exceptId`: [{ courseId, tutorId }]. */
export async function findCoursesTaughtFromUniversity(university, exceptId) {
  return prisma.tutorCourse.findMany({
    where: {
      status: 'Approved',
      tutorId: { not: exceptId },
      tutor: { user: { university, isActive: true, isTutorApproved: true } },
    },
    select: { courseId: true, tutorId: true },
  });
}

export async function findTutorCoursesByStatus(tutorId, status, limit = 50) {
  return prisma.tutorCourse.findMany({
    where: { tutorId, status },
    include: TUTOR_COURSE_INCLUDE,
    take: limit,
  });
}

export async function findTutorsForCourse(courseId, limit = 50) {
  return prisma.tutorCourse.findMany({
    where: { courseId, status: 'Approved' },
    include: {
      tutor: { include: { user: true } },
      course: true,
    },
    take: limit,
  });
}

/**
 * Tutors offering a course today, for the admin manual-session form: approved,
 * active and with the course `Approved` (neither in review nor paused). It does
 * not apply the student listing rule on free hours: an admin may arrange a
 * session with a tutor hidden from students.
 * `acceptsPackages`: whether an hours package can be created with them.
 * `pricePerHour`: what they charge in this course.
 * @returns {Promise<Array<{ id: string, name: string, email: string, acceptsPackages: boolean, pricePerHour: number|null }>>}
 */
export async function findOfferingTutorsForCourse(courseId) {
  const rows = await prisma.tutorCourse.findMany({
    where: {
      courseId,
      status: 'Approved',
      tutor: { user: { isActive: true, isTutorApproved: true } },
    },
    select: {
      pricePerHour: true,
      course: { select: { basePrice: true } },
      tutor: {
        select: {
          user: { select: { id: true, name: true, email: true, schedule: { select: { acceptsPackages: true } } } },
        },
      },
    },
    orderBy: { tutor: { user: { name: 'asc' } } },
  });
  return rows.map(({ pricePerHour, course, tutor: { user: { schedule, ...user } } }) => ({
    ...user,
    acceptsPackages: acceptsPackages(schedule),
    pricePerHour: tutorPricePerHour({ basePrice: course.basePrice, tutorPrice: pricePerHour }),
  }));
}

export async function addTutorCourse(tutorId, courseId, { experience, workSampleUrl } = {}) {
  return prisma.tutorCourse.create({
    data: {
      tutorId,
      courseId,
      status: 'Pending',
      ...(experience ? { experience } : {}),
      ...(workSampleUrl ? { workSampleUrl } : {}),
    },
    include: TUTOR_COURSE_INCLUDE,
  });
}

export async function addTutorCourses(tutorId, courses) {
  return prisma.$transaction(
    courses.map(({ courseId, experience, workSampleUrl }) =>
      prisma.tutorCourse.create({
        data: {
          tutorId,
          courseId,
          status: 'Pending',
          ...(experience ? { experience } : {}),
          ...(workSampleUrl ? { workSampleUrl } : {}),
        },
        include: TUTOR_COURSE_INCLUDE,
      }),
    ),
  );
}

export async function updateTutorCourseStatus(tutorId, courseId, status) {
  return prisma.tutorCourse.update({
    where: { tutorId_courseId: { tutorId, courseId } },
    data: { status },
    include: TUTOR_COURSE_INCLUDE,
  });
}

export async function findTutorCourse(tutorId, courseId) {
  return prisma.tutorCourse.findUnique({
    where: { tutorId_courseId: { tutorId, courseId } },
  });
}

/**
 * Move a row to `to` only if it is still in `from`, atomically: a course that an
 * admin rejected a moment ago cannot be brought back by a tutor's stale resume.
 * @returns {Promise<boolean>} whether the row moved
 */
export async function moveTutorCourseStatus(tutorId, courseId, from, to) {
  const { count } = await prisma.tutorCourse.updateMany({
    where: { tutorId, courseId, status: from },
    data: { status: to },
  });
  return count > 0;
}

/**
 * The tutor's own price per hour in a course (null = the recommended one). Only
 * on a course they are approved for, checked in the same write.
 * @returns {Promise<boolean>} whether it was saved
 */
export async function setTutorCoursePrice(tutorId, courseId, pricePerHour) {
  const { count } = await prisma.tutorCourse.updateMany({
    where: { tutorId, courseId, status: { in: ['Approved', 'Paused'] } },
    data: { pricePerHour },
  });
  return count > 0;
}

export async function removeTutorCourse(tutorId, courseId) {
  await prisma.tutorCourse.delete({
    where: { tutorId_courseId: { tutorId, courseId } },
  });
}

// ===== PENDING COURSE REQUESTS (admin view) =====

/**
 * Materias que tutores YA aprobados piden dictar (admin → Tutores →
 * Solicitudes de materia). Las de una postulación abierta se revisan con la
 * postulación. Solo campos públicos del tutor: nunca la fila completa de
 * `users` (passwordHash, tokens…).
 */
export async function findAllPendingCourseRequests() {
  return prisma.tutorCourse.findMany({
    where: { status: 'Pending', tutor: { user: { isTutorApproved: true } } },
    select: {
      tutorId: true,
      courseId: true,
      experience: true,
      workSampleUrl: true,
      course: { select: { id: true, code: true, name: true } },
      tutor: { select: { user: { select: { id: true, name: true, email: true, isActive: true } } } },
    },
    orderBy: [{ course: { code: 'asc' } }],
  });
}
