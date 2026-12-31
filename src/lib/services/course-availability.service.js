/**
 * Disponibilidad conjunta de una materia (plan F8.6).
 *
 * Al elegir una materia el estudiante ya no escoge tutor primero: ve las horas
 * en que alguien la puede dictar y, en cada hora, quiénes, con su puntuación
 * EN ESA MATERIA. Se calcula en el servidor con las mismas reglas que valida el
 * cobro (bloques publicados, descanso entre tutorías, horas máximas por día y
 * duración máxima de cada tutor), para no ofrecer horas que luego se rechazan.
 * Es lo que le faltaba a la vista conjunta vieja, apagada el 2026-11-02.
 */

import * as userService from './user.service';
import * as userRepository from '../repositories/user.repository';
import * as availabilityRepository from '../repositories/availability.repository';
import * as sessionRepository from '../repositories/session.repository';
import { buildManualSessionSlots, MANUAL_SLOT_DAYS_AHEAD } from '../availability/manual-session-slots';
import { acceptsPackages } from '@/shared/payments/package-math';
import { tutorPricePerHour } from '@/shared/payments/tutor-price';
import { maxSessionMinutesOf } from '@/shared/sessions/session-duration';
import { isKnownUniversity } from '@/shared/universities/universities';
import { STUDENT_BOOKING_NOTICE_MINUTES } from '@/shared/config/availability';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Tope de tutores considerados por materia (el mismo de la búsqueda). */
const MAX_TUTORS = 50;

function groupBy(items, keyOf) {
  const map = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

/** Lo que cobra por hora en esta materia, con la misma regla del cobro. */
function priceIn(tutor, courseId) {
  const offering = tutor.tutorProfile?.tutorCourses?.find((tc) => tc.courseId === courseId);
  return tutorPricePerHour({ basePrice: offering?.course?.basePrice, tutorPrice: offering?.pricePerHour });
}

/**
 * Puntuación corregida por cantidad de reseñas: con pocas, se acerca al
 * promedio esperado, para que un 5,0 de una reseña no pase a un 4,8 de treinta.
 */
const EXPECTED_RATING = 4.5;
const EXPECTED_RATING_WEIGHT = 5;
const weighted = (rating, count) => (
  (rating * count + EXPECTED_RATING * EXPECTED_RATING_WEIGHT) / (count + EXPECTED_RATING_WEIGHT)
);

/** Con reseñas en esta materia, con reseñas solo en otras, sin reseñas. */
function reviewTier(tutor) {
  if (tutor.reviewCount > 0) return 0;
  return tutor.overallReviewCount > 0 ? 1 : 2;
}

/** Primero quien tiene reseñas en la materia; después, puntuación corregida, más reseñas y nombre. */
function compareTutors(a, b) {
  const tier = reviewTier(a);
  if (tier !== reviewTier(b)) return tier - reviewTier(b);
  const [rating, count] = tier === 0 ? ['rating', 'reviewCount'] : ['overallRating', 'overallReviewCount'];
  return (
    weighted(b[rating], b[count]) - weighted(a[rating], a[count])
    || b[count] - a[count]
    || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
  );
}

/** Tutors of the viewer's own university; none without a viewer or a university. */
async function idsInUniversityOf(viewerId, tutorIds) {
  const university = viewerId ? await userRepository.findUniversity(viewerId) : null;
  return isKnownUniversity(university) ? userRepository.findIdsInUniversity(tutorIds, university) : new Set();
}

/**
 * @param {string} courseId
 * @param {object} [options]
 * @param {string|null} [options.viewerId]  quien consulta: no se ofrece a sí mismo
 * @param {Date} [options.now]
 * @returns {Promise<{
 *   tutors: Array<{ id: string, name: string, profilePictureUrl: string|null, rating: number,
 *     reviewCount: number, overallRating: number, overallReviewCount: number, bio: string|null,
 *     pricePerHour: number|null, acceptsPackages: boolean, sameUniversity: boolean }>,
 *   slots: Array<{ startTimestamp: string, options: Array<{ tutorId: string, durations: number[] }> }>,
 * }>}  `rating` es en esta materia y `overallRating`, en todas. `sameUniversity`: es de la universidad de quien consulta (nunca se dice cuál). `tutors` ya ordenados; las opciones de cada hora siguen ese orden.
 */
export async function getCourseAvailability(courseId, { viewerId = null, now = new Date() } = {}) {
  const { tutors: listed } = await userService.getTutorsByCourse(courseId, MAX_TUTORS);

  const tutors = listed
    .filter((tutor) => tutor.id && tutor.id !== viewerId)
    .map((tutor) => ({
      id: tutor.id,
      name: tutor.name || '',
      profilePictureUrl: tutor.profilePictureUrl ?? null,
      rating: Number(tutor.subjectRating) || 0,
      reviewCount: Number(tutor.subjectReviewCount) || 0,
      overallRating: Number(tutor.tutorProfile?.review) || 0,
      overallReviewCount: Number(tutor.tutorProfile?.numReview) || 0,
      bio: tutor.tutorProfile?.bio?.trim() || null,
      pricePerHour: priceIn(tutor, courseId),
    }))
    .sort(compareTutors);

  if (tutors.length === 0) return { tutors: [], slots: [] };

  const ids = tutors.map((tutor) => tutor.id);
  const [blocks, schedules, sessions, ownUniversity] = await Promise.all([
    availabilityRepository.findAvailabilityByUserIds(ids),
    availabilityRepository.findSchedulesByUserIds(ids),
    // Desde un día atrás, para que lo ya dictado hoy cuente en el máximo diario.
    sessionRepository.findActiveTimesByTutorsInRange(
      ids,
      new Date(now.getTime() - MS_PER_DAY),
      new Date(now.getTime() + (MANUAL_SLOT_DAYS_AHEAD + 2) * MS_PER_DAY),
    ),
    idsInUniversityOf(viewerId, ids),
  ]);

  const blocksByTutor = groupBy(blocks, (block) => block.userId);
  const sessionsByTutor = groupBy(sessions, (session) => session.tutorId);
  const scheduleByTutor = new Map(schedules.map((schedule) => [schedule.userId, schedule]));

  const optionsByStart = new Map();
  for (const tutor of tutors) {
    const schedule = scheduleByTutor.get(tutor.id) ?? null;
    const { days } = buildManualSessionSlots({
      blocks: blocksByTutor.get(tutor.id) ?? [],
      schedule,
      sessions: sessionsByTutor.get(tutor.id) ?? [],
      now,
      maxSessionMinutes: maxSessionMinutesOf(schedule),
      minNoticeMinutes: STUDENT_BOOKING_NOTICE_MINUTES,
    });
    for (const { slots } of days) {
      for (const { startTimestamp, durations } of slots) {
        if (!optionsByStart.has(startTimestamp)) optionsByStart.set(startTimestamp, []);
        optionsByStart.get(startTimestamp).push({ tutorId: tutor.id, durations });
      }
    }
  }

  const slots = [...optionsByStart.entries()]
    .sort(([a], [b]) => Date.parse(a) - Date.parse(b))
    .map(([startTimestamp, options]) => ({ startTimestamp, options }));

  return {
    tutors: tutors.map((tutor) => ({
      ...tutor,
      acceptsPackages: acceptsPackages(scheduleByTutor.get(tutor.id)),
      sameUniversity: ownUniversity.has(tutor.id),
    })),
    slots,
  };
}
