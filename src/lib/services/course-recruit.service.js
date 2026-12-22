/**
 * Aviso "pide esta materia" (plan F9.2).
 *
 * Desde admin → Personas → Reclutamiento, en una materia con estudiantes
 * esperando («Avísame») y sin tutor visible, el admin le escribe a los tutores
 * de esa carrera que todavía no la tienen: correo por Brevo + notificación de
 * campana. Nada automático.
 *
 * - A quién: course-notify.repository (RECRUIT_ELIGIBLE_SQL), la misma regla
 *   que cuenta los tutores del tablero.
 * - Margen: no se le vuelve a escribir al mismo tutor por la misma materia
 *   antes de `COURSE_RECRUIT_COOLDOWN_DAYS`; los saltados vuelven en
 *   `skipped` con `RECENTLY_INVITED`.
 * - Tope: máximo un aviso por tutor al día (día de Bogotá), de la materia que
 *   sea; los saltados vuelven con `DAILY_LIMIT` y se les puede escribir mañana.
 * - La notificación se crea solo si el correo salió, y hace de registro del
 *   aviso (metadata.courseId), como el recordatorio de horario.
 * - Cada envío queda en la auditoría del admin (TUTOR_COURSE_RECRUIT).
 */

import * as notifyRepo from '../repositories/course-notify.repository';
import * as academicRepo from '../repositories/academic.repository';
import * as auditService from './admin-audit.service';
import { isTutorCourseRecruitConfigured, sendTutorCourseRecruit } from './email.service';
import { COURSE_RECRUIT_TYPE, notifyCourseRecruit } from './notification.service';
import { countListedTutorsForCourses } from './tutor-listing.service';
import { COURSE_RECRUIT_COOLDOWN_DAYS } from '@/shared/config/availability';
import { bogotaDayToInstant, bogotaToday } from '@/shared/metrics/period';

const { ADMIN_ACTIONS } = auditService;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function domainError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** Desde cuándo un aviso de la misma materia todavía cuenta como reciente. */
export function recruitCooldownSince(now = Date.now()) {
  return new Date(now - COURSE_RECRUIT_COOLDOWN_DAYS * MS_PER_DAY);
}

/** Medianoche de hoy en Bogotá: un aviso desde entonces gasta el tope del día. */
export function recruitDayStart(now = new Date()) {
  return bogotaDayToInstant(bogotaToday(now));
}

/**
 * Por materia, para el tablero: a cuántos tutores se les puede escribir hoy,
 * a cuántos solo desde mañana (tope diario) y cuándo salió el último aviso.
 * @param {string[]} courseIds
 * @returns {Promise<Map<string, { recruitableTutors: number, recruitableTomorrow: number, lastInvitedAt: Date|null }>>}
 */
export async function getRecruitableTutorsByCourse(courseIds) {
  return notifyRepo.countRecruitableTutorsByCourse(courseIds, {
    inviteType: COURSE_RECRUIT_TYPE,
    since: recruitCooldownSince(),
    dayStart: recruitDayStart(),
  });
}

/**
 * Escribe a los tutores de la carrera que pueden pedir la materia.
 *
 * @param {Object} args
 * @param {string}  args.courseId
 * @param {string}  args.adminId
 * @param {Request} [args.request]
 * @returns {Promise<{ course: object, waiting: number, sent: object[], failed: object[], skipped: object[] }>}
 *
 * @throws EMAIL_TEMPLATE_NOT_CONFIGURED  falta el ID de plantilla de Brevo
 * @throws COURSE_NOT_FOUND               la materia no existe
 * @throws NO_WAITING_STUDENTS            ya nadie la está esperando
 * @throws COURSE_HAS_TUTOR               ya hay un tutor visible
 */
export async function sendCourseRecruitInvites({ courseId, adminId, request }) {
  if (!isTutorCourseRecruitConfigured()) {
    throw domainError(
      'La plantilla de Brevo del aviso de materias no está configurada todavía (TEMPLATE_IDS.TUTOR_COURSE_RECRUIT en email.service.js).',
      'EMAIL_TEMPLATE_NOT_CONFIGURED',
    );
  }

  const course = await academicRepo.findCourseById(courseId);
  if (!course) throw domainError('Course not found', 'COURSE_NOT_FOUND');

  // El tablero puede llevar rato abierto: se revisa de nuevo que la materia
  // siga necesitando tutor antes de escribirle a nadie.
  const [waiting, listed] = await Promise.all([
    notifyRepo.countPendingByCourse(courseId),
    countListedTutorsForCourses([courseId]),
  ]);
  if (waiting === 0) {
    throw domainError('Nobody is waiting for this course anymore', 'NO_WAITING_STUDENTS');
  }
  if ((listed.get(courseId) ?? 0) > 0) {
    throw domainError('A tutor already shows for this course', 'COURSE_HAS_TUTOR');
  }

  const candidates = await notifyRepo.findRecruitCandidates(courseId, COURSE_RECRUIT_TYPE);
  const since = recruitCooldownSince().getTime();
  const dayStart = recruitDayStart().getTime();

  const sent = [];
  const failed = [];
  const skipped = [];
  const targets = [];

  for (const tutor of candidates) {
    const lastInvitedAt = tutor.lastInvitedAt ?? null;
    if (lastInvitedAt && new Date(lastInvitedAt).getTime() > since) {
      skipped.push({ userId: tutor.id, email: tutor.email, reason: 'RECENTLY_INVITED', lastInvitedAt });
      continue;
    }
    if (tutor.lastAnyInviteAt && new Date(tutor.lastAnyInviteAt).getTime() >= dayStart) {
      skipped.push({ userId: tutor.id, email: tutor.email, reason: 'DAILY_LIMIT', lastInvitedAt });
      continue;
    }
    targets.push(tutor);
  }

  const courseInfo = { courseId: course.id, courseCode: course.code, courseName: course.name, waiting };

  // Cada envío es independiente: un rebote no tumba el resto del lote.
  const results = await Promise.allSettled(
    targets.map(async (tutor) => {
      await sendTutorCourseRecruit({ email: tutor.email, name: tutor.name }, courseInfo);
      // Solo tras el correo: la notificación es también el registro del aviso.
      await notifyCourseRecruit(tutor.id, { ...courseInfo, sentById: adminId, email: tutor.email });
    }),
  );

  results.forEach((result, index) => {
    const tutor = targets[index];
    if (result.status === 'fulfilled') {
      sent.push({ userId: tutor.id, email: tutor.email });
    } else {
      console.error(
        `[course-recruit.service.sendCourseRecruitInvites] ${tutor.email}:`,
        result.reason?.message || result.reason,
      );
      failed.push({ userId: tutor.id, email: tutor.email, reason: 'SEND_FAILED' });
    }
  });

  if (sent.length > 0 || failed.length > 0) {
    await auditService.logAction({
      adminId,
      action: ADMIN_ACTIONS.TUTOR_COURSE_RECRUIT,
      targetType: 'Course',
      targetId: course.id,
      payload: {
        courseCode: course.code,
        waiting,
        sentUserIds: sent.map((s) => s.userId),
        failedUserIds: failed.map((f) => f.userId),
        skippedCount: skipped.length,
      },
      request,
    });
  }

  return {
    course: { id: course.id, code: course.code, name: course.name },
    waiting,
    sent,
    failed,
    skipped,
  };
}
