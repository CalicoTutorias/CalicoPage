import prisma from '../prisma';
import crypto from 'crypto';
import { Prisma } from '../../generated/prisma';
import { startOfTodayAsDbDate } from '@/shared/availability/listing-visibility';

const ACTIVE_PENDING_SQL = `"notified_at" IS NULL AND "cancelled_at" IS NULL`;

function statusFromRow(row) {
  if (row.cancelledAt) return 'cancelled';
  if (row.notifiedAt) return 'notified';
  return 'pending';
}

function mapSubscription(row) {
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.studentId,
    courseId: row.courseId,
    notificationEmail: row.notificationEmail,
    source: row.source,
    notifiedAt: row.notifiedAt,
    cancelledAt: row.cancelledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    studentName: row.studentName,
    studentEmail: row.studentEmail,
    courseName: row.courseName,
    courseCode: row.courseCode,
    status: statusFromRow(row),
  };
}

/**
 * Pares (courseId, tutorId) de tutores CANDIDATOS a aparecer por materia:
 * materia aprobada para el tutor, tutor aprobado y activo, con foto de perfil
 * y al menos un bloque de disponibilidad a futuro (semanal o de fecha ≥ hoy).
 * Es el paso 1 de `listing-visibility.js` en SQL; el veredicto final (horas
 * libres mínimas) lo pone `tutor-listing.service.countListedTutorsForCourses`.
 *
 * Cada par trae el precio recomendado de la materia y el propio del tutor (null
 * = el recomendado), para el precio «desde» de la tarjeta.
 *
 * @param {string[]} courseIds
 * @returns {Promise<Array<{ courseId: string, tutorId: string, basePrice: unknown, tutorPrice: unknown }>>}
 */
export async function findListingCandidatesForCourses(courseIds) {
  if (!Array.isArray(courseIds) || courseIds.length === 0) return [];

  const today = startOfTodayAsDbDate();
  const placeholders = courseIds.map((_, index) => `$${index + 2}`).join(', ');

  const rows = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT tc.course_id AS "courseId", tc.tutor_id AS "tutorId",
      c.base_price AS "basePrice", tc.price_per_hour AS "tutorPrice"
    FROM tutor_courses tc
    JOIN courses c ON c.id = tc.course_id
    JOIN tutor_profiles tp ON tp.user_id = tc.tutor_id
    JOIN users u ON u.id = tp.user_id
    JOIN availabilities a ON a.user_id = tc.tutor_id
    WHERE tc.course_id IN (${placeholders})
      AND tc.status = 'Approved'
      AND u.is_tutor_approved = true
      AND u.is_active = true
      AND NULLIF(btrim(u.profile_picture_url), '') IS NOT NULL
      AND (
        a.recurring = true
        OR a.specific_date >= $1
      )
  `, today, ...courseIds);

  return rows.map(({ courseId, tutorId, basePrice, tutorPrice }) => ({ courseId, tutorId, basePrice, tutorPrice }));
}

export async function findPendingByStudentAndCourse(studentId, courseId) {
  const rows = await prisma.$queryRaw`
    SELECT
      id,
      student_id AS "studentId",
      course_id AS "courseId",
      notification_email AS "notificationEmail",
      source,
      notified_at AS "notifiedAt",
      cancelled_at AS "cancelledAt",
      created_at AS "createdAt",
      updated_at AS "updatedAt"
    FROM course_notify_subscriptions
    WHERE student_id = ${studentId}
      AND course_id = ${courseId}
      AND notified_at IS NULL
      AND cancelled_at IS NULL
    LIMIT 1
  `;

  return mapSubscription(rows?.[0]);
}

export async function createPendingSubscription({ studentId, courseId, notificationEmail, source }) {
  const id = crypto.randomUUID();
  const rows = await prisma.$queryRaw`
    INSERT INTO course_notify_subscriptions (
      id,
      student_id,
      course_id,
      notification_email,
      source,
      updated_at
    )
    VALUES (
      ${id},
      ${studentId},
      ${courseId},
      ${notificationEmail},
      ${source || 'unknown'},
      CURRENT_TIMESTAMP
    )
    ON CONFLICT DO NOTHING
    RETURNING
      id,
      student_id AS "studentId",
      course_id AS "courseId",
      notification_email AS "notificationEmail",
      source,
      notified_at AS "notifiedAt",
      cancelled_at AS "cancelledAt",
      created_at AS "createdAt",
      updated_at AS "updatedAt"
  `;

  return mapSubscription(rows?.[0]);
}

export async function findPendingByCourse(courseId) {
  const rows = await prisma.$queryRaw`
    SELECT
      s.id,
      s.student_id AS "studentId",
      s.course_id AS "courseId",
      s.notification_email AS "notificationEmail",
      s.source,
      s.notified_at AS "notifiedAt",
      s.cancelled_at AS "cancelledAt",
      s.created_at AS "createdAt",
      s.updated_at AS "updatedAt",
      u.name AS "studentName",
      u.email AS "studentEmail",
      c.name AS "courseName",
      c.code AS "courseCode"
    FROM course_notify_subscriptions s
    JOIN users u ON u.id = s.student_id
    JOIN courses c ON c.id = s.course_id
    WHERE s.course_id = ${courseId}
      AND s.notified_at IS NULL
      AND s.cancelled_at IS NULL
    ORDER BY s.created_at ASC
  `;

  return rows.map(mapSubscription);
}

export async function markNotified(subscriptionId) {
  const rows = await prisma.$queryRaw`
    UPDATE course_notify_subscriptions
    SET notified_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ${subscriptionId}
      AND notified_at IS NULL
      AND cancelled_at IS NULL
    RETURNING
      id,
      student_id AS "studentId",
      course_id AS "courseId",
      notification_email AS "notificationEmail",
      source,
      notified_at AS "notifiedAt",
      cancelled_at AS "cancelledAt",
      created_at AS "createdAt",
      updated_at AS "updatedAt"
  `;

  return mapSubscription(rows?.[0]);
}

export async function findApprovedCourseIdsForTutor(tutorId) {
  const rows = await prisma.$queryRaw`
    SELECT course_id AS "courseId"
    FROM tutor_courses
    WHERE tutor_id = ${tutorId}
      AND status = 'Approved'
  `;

  return rows.map((row) => row.courseId);
}

export async function findApprovedCourseIdsWithPendingSubscriptions(tutorId) {
  const rows = await prisma.$queryRaw`
    SELECT DISTINCT tc.course_id AS "courseId"
    FROM tutor_courses tc
    JOIN course_notify_subscriptions s ON s.course_id = tc.course_id
    WHERE tc.tutor_id = ${tutorId}
      AND tc.status = 'Approved'
      AND s.notified_at IS NULL
      AND s.cancelled_at IS NULL
  `;

  return rows.map((row) => row.courseId);
}

export async function listAdminSubscriptions({ status, limit = 100 } = {}) {
  const normalizedLimit = Math.min(Math.max(Number(limit) || 100, 1), 250);
  let statusFilter = '';
  if (status === 'pending') statusFilter = `AND s.${ACTIVE_PENDING_SQL}`;
  if (status === 'notified') statusFilter = 'AND s.notified_at IS NOT NULL';
  if (status === 'cancelled') statusFilter = 'AND s.cancelled_at IS NOT NULL';

  const rows = await prisma.$queryRawUnsafe(`
    SELECT
      s.id,
      s.student_id AS "studentId",
      s.course_id AS "courseId",
      s.notification_email AS "notificationEmail",
      s.source,
      s.notified_at AS "notifiedAt",
      s.cancelled_at AS "cancelledAt",
      s.created_at AS "createdAt",
      s.updated_at AS "updatedAt",
      u.name AS "studentName",
      u.email AS "studentEmail",
      c.name AS "courseName",
      c.code AS "courseCode"
    FROM course_notify_subscriptions s
    JOIN users u ON u.id = s.student_id
    JOIN courses c ON c.id = s.course_id
    WHERE 1 = 1
      ${statusFilter}
    ORDER BY s.created_at DESC
    LIMIT $1
  `, normalizedLimit);

  return rows.map(mapSubscription);
}

export async function getAdminMetrics() {
  const [summaryRows, topCourses] = await Promise.all([
    prisma.$queryRaw`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE notified_at IS NULL AND cancelled_at IS NULL)::int AS pending,
        COUNT(*) FILTER (WHERE notified_at IS NOT NULL)::int AS notified,
        COUNT(*) FILTER (WHERE cancelled_at IS NOT NULL)::int AS cancelled,
        (
          AVG(EXTRACT(EPOCH FROM (notified_at - created_at)) / 3600)
          FILTER (WHERE notified_at IS NOT NULL)
        )::float AS "avgHoursToNotify"
      FROM course_notify_subscriptions
    `,
    prisma.$queryRaw`
      SELECT
        c.id AS "courseId",
        c.name AS "courseName",
        c.code AS "courseCode",
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE s.notified_at IS NULL AND s.cancelled_at IS NULL)::int AS pending
      FROM course_notify_subscriptions s
      JOIN courses c ON c.id = s.course_id
      GROUP BY c.id, c.name, c.code
      ORDER BY pending DESC, total DESC, c.name ASC
      LIMIT 10
    `,
  ]);

  return {
    summary: summaryRows?.[0] || {
      total: 0,
      pending: 0,
      notified: 0,
      cancelled: 0,
      avgHoursToNotify: null,
    },
    topCourses,
  };
}

/**
 * Demanda abierta de «Avísame» por materia: suscripciones sin notificar ni
 * cancelar, cuántas son y desde cuándo espera la más antigua. Junto con el
 * estado de oferta de cada materia: tutores con la materia aprobada (activos
 * y aprobados como tutor) y solicitudes de materia pendientes de tutores ya
 * aprobados. La disponibilidad real (lo que ve el estudiante) la calcula el
 * servicio con la misma regla del buscador.
 */
export async function findOpenDemandByCourse() {
  const rows = await prisma.$queryRaw`
    SELECT
      c.id   AS "courseId",
      c.code AS "courseCode",
      c.name AS "courseName",
      COUNT(*)::int     AS waiting,
      MIN(s.created_at) AS "oldestAt",
      (
        SELECT COUNT(*)::int
        FROM tutor_courses tc
        JOIN users u ON u.id = tc.tutor_id
        WHERE tc.course_id = c.id AND tc.status = 'Approved'
          AND u.is_tutor_approved = true AND u.is_active = true
      ) AS "approvedTutors",
      (
        SELECT COUNT(*)::int
        FROM tutor_courses tc
        JOIN users u ON u.id = tc.tutor_id
        WHERE tc.course_id = c.id AND tc.status = 'Pending'
          AND u.is_tutor_approved = true
      ) AS "pendingRequests"
    FROM course_notify_subscriptions s
    JOIN courses c ON c.id = s.course_id
    WHERE s.notified_at IS NULL AND s.cancelled_at IS NULL
    GROUP BY c.id, c.code, c.name
  `;
  return rows;
}

/**
 * Estudiantes que siguen esperando una materia (suscripciones «Avísame» sin
 * avisar ni cancelar).
 * @param {string} courseId
 * @returns {Promise<number>}
 */
export async function countPendingByCourse(courseId) {
  const rows = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS waiting
    FROM course_notify_subscriptions
    WHERE course_id = ${courseId}
      AND notified_at IS NULL AND cancelled_at IS NULL
  `;
  return Number(rows[0]?.waiting ?? 0);
}

// ─── Aviso "pide esta materia" a tutores (plan F9.2) ─────────────────────

/**
 * A quién se le puede pedir que dicte la materia `c` (una fila de `courses`)
 * el tutor `u` (una fila de `users`). Una sola regla para el envío y para el
 * conteo del tablero:
 *   - tutor aprobado y activo;
 *   - de la carrera de la materia: es su carrera (users.career_id) o ya dicta
 *     otra materia de esa carrera (aprobada o en pausa). Así una materia de
 *     MATE también llega a quien estudia otra cosa pero ya dicta MATE;
 *   - todavía no tiene la materia en ningún estado: ni aprobada, ni pedida,
 *     ni en pausa, ni rechazada.
 */
const RECRUIT_ELIGIBLE_SQL = Prisma.sql`
  u.is_tutor_approved = true
  AND u.is_active = true
  AND NOT EXISTS (
    SELECT 1 FROM tutor_courses own
    WHERE own.tutor_id = u.id AND own.course_id = c.id
  )
  AND (
    u.career_id = c.career_id
    OR EXISTS (
      SELECT 1
      FROM tutor_courses tc2
      JOIN courses c2 ON c2.id = tc2.course_id
      WHERE tc2.tutor_id = u.id
        AND tc2.status IN ('Approved', 'Paused')
        AND c2.career_id = c.career_id
    )
  )
`;

/** Notificaciones del aviso de una materia: `n` es una fila de `notifications`. */
function recruitInviteSql(inviteType) {
  return Prisma.sql`n.type = ${inviteType} AND n.metadata->>'courseId' = c.id`;
}

/**
 * Tutores a los que se les puede pedir la materia, con el último aviso que
 * recibieron POR ESTA materia y el último por CUALQUIER materia (la
 * notificación de campana hace de registro). El margen entre avisos y el tope
 * diario los aplica el servicio.
 *
 * @param {string} courseId
 * @param {string} inviteType  tipo de notificación del aviso
 * @returns {Promise<Array<{ id: string, email: string, name: string|null, lastInvitedAt: Date|null, lastAnyInviteAt: Date|null }>>}
 */
export async function findRecruitCandidates(courseId, inviteType) {
  return prisma.$queryRaw`
    SELECT
      u.id,
      u.email,
      u.name,
      (
        SELECT MAX(n.created_at) FROM notifications n
        WHERE n.user_id = u.id AND ${recruitInviteSql(inviteType)}
      ) AS "lastInvitedAt",
      (
        SELECT MAX(n.created_at) FROM notifications n
        WHERE n.user_id = u.id AND n.type = ${inviteType}
      ) AS "lastAnyInviteAt"
    FROM courses c
    JOIN users u ON ${RECRUIT_ELIGIBLE_SQL}
    WHERE c.id = ${courseId}
    ORDER BY u.name, u.email
  `;
}

/**
 * Por materia: a cuántos tutores se les puede escribir HOY (sin contar a los
 * que ya recibieron el aviso de esa materia después de `since`), a cuántos hay
 * que esperar a mañana porque hoy (desde `dayStart`) ya recibieron el de otra
 * materia, y cuándo salió el último aviso de esa materia.
 *
 * @param {string[]} courseIds
 * @param {{ inviteType: string, since: Date, dayStart: Date }} opts
 * @returns {Promise<Map<string, { recruitableTutors: number, recruitableTomorrow: number, lastInvitedAt: Date|null }>>}
 */
export async function countRecruitableTutorsByCourse(courseIds, { inviteType, since, dayStart }) {
  const ids = [...new Set((courseIds ?? []).filter(Boolean))];
  if (ids.length === 0) return new Map();

  const rows = await prisma.$queryRaw`
    SELECT
      c.id AS "courseId",
      tutors.today AS "recruitableTutors",
      tutors.tomorrow AS "recruitableTomorrow",
      (
        SELECT MAX(n.created_at) FROM notifications n
        WHERE ${recruitInviteSql(inviteType)}
      ) AS "lastInvitedAt"
    FROM courses c
    CROSS JOIN LATERAL (
      SELECT
        COUNT(*) FILTER (WHERE NOT t."invitedToday")::int AS today,
        COUNT(*) FILTER (WHERE t."invitedToday")::int AS tomorrow
      FROM (
        SELECT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.user_id = u.id AND n.type = ${inviteType} AND n.created_at >= ${dayStart}
        ) AS "invitedToday"
        FROM users u
        WHERE ${RECRUIT_ELIGIBLE_SQL}
          AND NOT EXISTS (
            SELECT 1 FROM notifications n
            WHERE n.user_id = u.id AND ${recruitInviteSql(inviteType)}
              AND n.created_at > ${since}
          )
      ) t
    ) tutors
    WHERE c.id IN (${Prisma.join(ids)})
  `;

  return new Map(rows.map((r) => [r.courseId, {
    recruitableTutors: Number(r.recruitableTutors ?? 0),
    recruitableTomorrow: Number(r.recruitableTomorrow ?? 0),
    lastInvitedAt: r.lastInvitedAt ?? null,
  }]));
}
