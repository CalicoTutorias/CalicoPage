/**
 * Seguimiento de tutores (plan F9.1): what each tutor rejected or canceled in
 * a period, read straight from `sessions`. Read-only.
 *
 * What counts:
 *   - rejected:  status 'Rejected'. Only a tutor can reject (POST
 *                /api/sessions/:id/reject), on a Pending session. Dated by
 *                `created_at`: the table keeps no rejection time, and the
 *                request comes right before the answer.
 *   - cancelled: status 'Canceled' AND cancelled_by = the tutor: the tutor
 *                canceled from their account, or an admin canceled at their
 *                request (Tutorías → Cancelar → "El tutor"). Calico's own
 *                cancellations (cancelled_by = an admin, a suspension) and a
 *                failed payment rollback (cancelled_by NULL) do not count.
 *                Dated by `cancelled_at`.
 *   - held:      sessions given in the period (context for the counts), by
 *                their start, with the metrics rule (heldSession).
 *   - noShows:   reports an admin confirmed against the tutor (session_no_shows,
 *                plan F7-A), refunded or rescheduled. Dated by the session
 *                they missed and charged to whoever was its tutor then. The
 *                cancellation that refunds one is not counted again.
 * Test courses (TEST123) never count.
 */

import { Prisma } from '../../generated/prisma';
import prisma from '../prisma';
import { countedSession, heldSession } from './metrics-exclusions';

/** Most incident rows one report returns (a semester has a handful). */
export const FOLLOW_UP_INCIDENTS_MAX = 500;

/** `column` within [from, to); TRUE when the period has no bounds. `column` is our own SQL. */
function inRange(column, { from, to }) {
  const parts = [];
  if (from) parts.push(Prisma.sql`${column} >= ${from}`);
  if (to) parts.push(Prisma.sql`${column} < ${to}`);
  return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`TRUE`;
}

const REJECTED_AT = Prisma.sql`s.created_at`;
const CANCELLED_AT = Prisma.sql`COALESCE(s.cancelled_at, s.created_at)`;
const IS_REJECTED = Prisma.sql`s.status = 'Rejected'`;
const IS_TUTOR_NO_SHOW = Prisma.sql`(n.status = 'Confirmed' AND n.absent_party = 'Tutor')`;
const IS_TUTOR_CANCEL = Prisma.sql`(s.status = 'Canceled' AND s.cancelled_by = s.tutor_id AND NOT EXISTS (
  SELECT 1 FROM session_no_shows n
  WHERE n.session_id = s.id AND n.resolution = 'Refund' AND ${IS_TUTOR_NO_SHOW}
))`;

/**
 * One row per approved tutor (active or suspended), plus anyone else with a
 * rejection or a tutor cancellation in the period (a tutor approval revoked
 * since).
 * @param {{ from: Date|null, to: Date|null }} range
 * @returns {Promise<Array<{ id, name, email, isActive, held, rejected, cancelled, noShows }>>}
 */
export async function countTutorIncidents(range) {
  const rows = await prisma.$queryRaw`
    WITH per_tutor AS (
      SELECT
        s.tutor_id,
        COUNT(*) FILTER (WHERE ${IS_REJECTED} AND ${inRange(REJECTED_AT, range)})::int        AS rejected,
        COUNT(*) FILTER (WHERE ${IS_TUTOR_CANCEL} AND ${inRange(CANCELLED_AT, range)})::int   AS cancelled,
        COUNT(*) FILTER (WHERE ${heldSession('s')} AND ${inRange(Prisma.sql`s.start_timestamp`, range)})::int AS held
      FROM sessions s
      WHERE ${countedSession('s')}
      GROUP BY s.tutor_id
    ),
    missed AS (
      SELECT n.tutor_id, COUNT(*)::int AS no_shows
      FROM session_no_shows n
      JOIN sessions s ON s.id = n.session_id
      WHERE ${IS_TUTOR_NO_SHOW} AND ${inRange(Prisma.sql`n.session_start`, range)} AND ${countedSession('s')}
      GROUP BY n.tutor_id
    )
    SELECT
      u.id,
      u.name,
      u.email,
      u.is_active                AS "isActive",
      COALESCE(p.held, 0)::int      AS held,
      COALESCE(p.rejected, 0)::int  AS rejected,
      COALESCE(p.cancelled, 0)::int AS cancelled,
      COALESCE(m.no_shows, 0)::int  AS "noShows"
    FROM users u
    LEFT JOIN per_tutor p ON p.tutor_id = u.id
    LEFT JOIN missed m ON m.tutor_id = u.id
    WHERE u.is_tutor_approved = TRUE
       OR p.rejected > 0
       OR p.cancelled > 0
       OR m.no_shows > 0
  `;
  return rows;
}

/**
 * The sessions behind the counts, newest first: what the admin brings up when
 * talking with the tutor. `viaCalico` is true when an admin made the
 * cancellation at the tutor's request (its SESSION_CANCEL audit row).
 * @param {{ from: Date|null, to: Date|null }} range
 * @returns {Promise<Array<{ id, tutorId, kind: 'rejected'|'cancelled'|'noShow', at, startTimestamp, courseCode, courseName, reason, viaCalico }>>}
 */
export async function listTutorIncidents(range) {
  return prisma.$queryRaw`
    SELECT
      s.id,
      s.tutor_id          AS "tutorId",
      CASE WHEN ${IS_REJECTED} THEN 'rejected' ELSE 'cancelled' END AS kind,
      CASE WHEN ${IS_REJECTED} THEN ${REJECTED_AT} ELSE ${CANCELLED_AT} END AS "at",
      s.start_timestamp   AS "startTimestamp",
      c.code              AS "courseCode",
      c.name              AS "courseName",
      s.cancellation_reason AS reason,
      EXISTS (
        SELECT 1 FROM admin_audit_log a
        WHERE a.action = 'SESSION_CANCEL' AND a.target_type = 'Session' AND a.target_id = s.id
      ) AS "viaCalico"
    FROM sessions s
    JOIN courses c ON c.id = s.course_id
    WHERE ${countedSession('s')}
      AND (
        (${IS_REJECTED} AND ${inRange(REJECTED_AT, range)})
        OR (${IS_TUTOR_CANCEL} AND ${inRange(CANCELLED_AT, range)})
      )
    UNION ALL
    SELECT
      n.id,
      n.tutor_id,
      'noShow',
      n.session_start,
      n.session_start,
      c.code,
      c.name,
      n.decision_note,
      FALSE
    FROM session_no_shows n
    JOIN sessions s ON s.id = n.session_id
    JOIN courses c ON c.id = s.course_id
    WHERE ${IS_TUTOR_NO_SHOW} AND ${inRange(Prisma.sql`n.session_start`, range)} AND ${countedSession('s')}
    ORDER BY "at" DESC, id
    LIMIT ${FOLLOW_UP_INCIDENTS_MAX}
  `;
}
