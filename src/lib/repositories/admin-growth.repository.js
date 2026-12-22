/**
 * Admin Growth Repository
 *
 * Read-only aggregate queries powering the "Crecimiento" admin page:
 *   - Repeat / retention (do students come back?)
 *   - Retention cohorts (does retention improve month over month?)
 *   - Course profitability (which subjects make or lose money?)
 *
 * Same conventions as admin-metrics.repository: raw SQL via `$queryRaw`
 * (for DATE_TRUNC / window functions / PERCENTILE_CONT that Prisma's
 * groupBy can't express), Decimals coerced to JS numbers here, camelCase
 * keys returned so the service/API never deal with snake_case.
 *
 * Segmentation:
 *   - `careerId`  filters by the STUDENT's career (who our loyal customers
 *     are) — used by retention + cohorts.
 * Nullable params use `null` for "all". The `${x}::text IS NULL` guard makes
 * a single query serve both the filtered and unfiltered case.
 *
 * Test courses (metrics-exclusions.js) are left out of every query that
 * reads sessions or payments.
 *
 * A session counts once it was held (`heldSession`: Completed, or Accepted and
 * already over), not only when `Completed`: no screen marks a session
 * Completed, so with that rule alone nobody ever came back.
 */

import prisma from '../prisma';
import { PREPAID_JOIN, WOMPI_COUNT, WOMPI_GROSS, countedSession, heldSession } from './metrics-exclusions';

const toNumber = (v) => (v == null ? 0 : Number(v));
const toNullableNumber = (v) => (v == null ? null : Number(v));

// ─── Retention / repeat ───────────────────────────────────────────────────

/**
 * Repeat behaviour for students with at least one held session in the
 * last `days` days, optionally restricted to a student career.
 *
 * Returns:
 *   - students:            distinct students active in the window
 *   - repeaters:           those with ≥2 held sessions in the window
 *   - sameTutorRepeaters:  those with ≥2 held sessions with one same tutor
 *   - medianGapDays:       median days between consecutive sessions (null if none)
 *   - repeatTicket / newTicket: avg paid amount per session for repeaters vs not
 */
export async function repeatOverview({ days = 90, careerId = null } = {}) {
  const rows = await prisma.$queryRaw`
    WITH base AS (
      SELECT sp.student_id, sp.session_id, s.tutor_id, s.start_timestamp
      FROM session_participants sp
      JOIN sessions s ON s.id = sp.session_id
      JOIN users    u ON u.id = sp.student_id
      WHERE ${heldSession('s')}
        AND s.start_timestamp >= NOW() - (${days}::int * INTERVAL '1 day')
        AND (${careerId}::text IS NULL OR u.career_id = ${careerId})
        AND ${countedSession('s')}
    ),
    per_student AS (
      SELECT student_id, COUNT(*)::int AS n
      FROM base GROUP BY student_id
    ),
    same_tutor AS (
      SELECT student_id
      FROM base
      GROUP BY student_id, tutor_id
      HAVING COUNT(*) >= 2
    ),
    gaps AS (
      SELECT EXTRACT(EPOCH FROM (
               start_timestamp
               - LAG(start_timestamp) OVER (PARTITION BY student_id ORDER BY start_timestamp)
             )) / 86400.0 AS gap_days
      FROM base
    ),
    tickets AS (
      -- List price, not the charged amount: the repeat-vs-new comparison
      -- measures willingness to pay, not how coupons were distributed.
      SELECT ps.n, p.original_amount::float8 AS amount
      FROM base b
      JOIN per_student ps ON ps.student_id = b.student_id
      JOIN payments p ON p.session_id = b.session_id
                     AND p.student_id  = b.student_id
                     AND p.status = 'paid'
    )
    SELECT
      (SELECT COUNT(*) FROM per_student)::int                                    AS students,
      (SELECT COUNT(*) FROM per_student WHERE n >= 2)::int                       AS repeaters,
      (SELECT COUNT(DISTINCT student_id) FROM same_tutor)::int                   AS same_tutor_repeaters,
      (SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY gap_days)
         FROM gaps WHERE gap_days IS NOT NULL)::float8                           AS median_gap_days,
      (SELECT AVG(amount) FROM tickets WHERE n >= 2)::float8                     AS repeat_ticket,
      (SELECT AVG(amount) FROM tickets WHERE n < 2)::float8                      AS new_ticket;
  `;
  const r = rows[0] || {};
  return {
    students:            toNumber(r.students),
    repeaters:           toNumber(r.repeaters),
    sameTutorRepeaters:  toNumber(r.same_tutor_repeaters),
    medianGapDays:       toNullableNumber(r.median_gap_days),
    repeatTicket:        toNullableNumber(r.repeat_ticket),
    newTicket:           toNullableNumber(r.new_ticket),
  };
}

/**
 * Monthly first-session cohorts over the last `months` months. For each
 * cohort (month of a student's FIRST held session) returns how many
 * students took a 2nd held session within 30 / 60 / 90 days.
 *
 * Note: cohorts are inherently longitudinal, so this ignores any short day
 * range and always looks back `months` from the current month.
 */
export async function retentionCohorts({ months = 12, careerId = null } = {}) {
  const rows = await prisma.$queryRaw`
    WITH firsts AS (
      SELECT sp.student_id, MIN(s.start_timestamp) AS first_at
      FROM session_participants sp
      JOIN sessions s ON s.id = sp.session_id
      JOIN users    u ON u.id = sp.student_id
      WHERE ${heldSession('s')}
        AND (${careerId}::text IS NULL OR u.career_id = ${careerId})
        AND ${countedSession('s')}
      GROUP BY sp.student_id
    ),
    seconds AS (
      SELECT f.student_id, f.first_at, MIN(s2.start_timestamp) AS second_at
      FROM firsts f
      JOIN session_participants sp2 ON sp2.student_id = f.student_id
      JOIN sessions s2 ON s2.id = sp2.session_id
                      AND ${heldSession('s2')}
                      AND s2.start_timestamp > f.first_at
                      AND ${countedSession('s2')}
      GROUP BY f.student_id, f.first_at
    )
    SELECT
      DATE_TRUNC('month', f.first_at)                                                          AS cohort_month,
      COUNT(*)::int                                                                            AS new_students,
      COUNT(sd.second_at) FILTER (WHERE sd.second_at <= f.first_at + INTERVAL '30 day')::int   AS d30,
      COUNT(sd.second_at) FILTER (WHERE sd.second_at <= f.first_at + INTERVAL '60 day')::int   AS d60,
      COUNT(sd.second_at) FILTER (WHERE sd.second_at <= f.first_at + INTERVAL '90 day')::int   AS d90
    FROM firsts f
    LEFT JOIN seconds sd ON sd.student_id = f.student_id
    WHERE f.first_at >= DATE_TRUNC('month', NOW()) - (${months}::int * INTERVAL '1 month')
    GROUP BY 1
    ORDER BY 1;
  `;
  return rows.map((r) => ({
    cohortMonth: r.cohort_month,
    newStudents: toNumber(r.new_students),
    d30:         toNumber(r.d30),
    d60:         toNumber(r.d60),
    d90:         toNumber(r.d90),
  }));
}

// ─── Engagement (active users by last login) ──────────────────────────────

/**
 * Count active users by LAST SEEN within the last `days` days, split into
 * approved tutors vs pure students. "Active" = the user was in the app
 * recently — `users.last_seen_at` is refreshed on login and on the
 * /api/auth/me heartbeat (the JWT persists, so login alone isn't enough).
 * Only counts non-suspended users.
 *
 * Throws if the `last_seen_at` column doesn't exist yet — the service
 * catches that and degrades to null so the page still renders pre-migration.
 */
export async function activeUsersSince({ days = 7 } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT
      COUNT(*) FILTER (WHERE is_tutor_approved = true)::int   AS active_tutors,
      COUNT(*) FILTER (WHERE is_tutor_approved = false)::int  AS active_students
    FROM users
    WHERE is_active = true
      AND last_seen_at IS NOT NULL
      AND last_seen_at >= NOW() - (${days}::int * INTERVAL '1 day');
  `;
  const r = rows[0] || {};
  return {
    activeTutors:   toNumber(r.active_tutors),
    activeStudents: toNumber(r.active_students),
    windowDays:     days,
  };
}

// ─── Profitability ──────────────────────────────────────────────────────

/**
 * Per-course payment volume in the last `days` days. Returns raw gross +
 * count + sessions; the fee math (Calico net via fees.js) is applied in the
 * service so fees stay a single source of truth.
 */
export async function courseProfitability({ days = 90 } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT
      c.id,
      c.code,
      c.name,
      c.base_price::float8                                    AS base_price,
      COUNT(p.id)::int                                        AS payments_count,
      COALESCE(SUM(p.amount), 0)::float8                      AS gross,
      COALESCE(SUM(p.original_amount), 0)::float8             AS list_gross,
      COALESCE(SUM(p.discount_amount), 0)::float8             AS discount,
      COALESCE(SUM(p.tutor_payout_base), 0)::float8           AS tutor_base,
      -- The tutor's share stored on each payment; rows from before it existed
      -- (tutor_payout_amount NULL) give their base and fees.js applies the rate.
      COALESCE(SUM(p.tutor_payout_amount), 0)::float8         AS tutor_owed_stored,
      COALESCE(SUM(p.tutor_payout_base) FILTER (WHERE p.tutor_payout_amount IS NULL), 0)::float8 AS tutor_base_unstored,
      COALESCE(SUM(p.tutor_payout_base - p.amount), 0)::float8 AS discount_calico,
      COUNT(DISTINCT s.id)::int                               AS sessions,
      -- Only real Wompi charges carry the gateway fee (manual sessions don't).
      COALESCE(${WOMPI_GROSS}, 0)::float8                     AS wompi_gross,
      COALESCE(${WOMPI_COUNT}, 0)::float8                     AS wompi_count
    FROM payments p
    JOIN sessions s ON s.id = p.session_id
    JOIN courses  c ON c.id = s.course_id
    ${PREPAID_JOIN}
    WHERE p.status = 'paid'
      -- Canceled in time: the hours went back to the prepaid package, nothing was paid.
      AND NOT (pk.id IS NOT NULL AND s.status IN ('Canceled', 'Rejected')
        AND s.cancellation_rule IS DISTINCT FROM 'Late' AND p.refund_status = 'None')
      AND p.created_at >= NOW() - (${days}::int * INTERVAL '1 day')
      AND ${countedSession('s')}
    GROUP BY c.id, c.code, c.name, c.base_price
    ORDER BY gross DESC;
  `;
  return rows.map((r) => ({
    id:            r.id,
    code:          r.code,
    name:          r.name,
    basePrice:      toNullableNumber(r.base_price),
    paymentsCount:  toNumber(r.payments_count),
    gross:          toNumber(r.gross),
    listGross:      toNumber(r.list_gross),
    discount:       toNumber(r.discount),
    tutorBase:      toNumber(r.tutor_base),
    tutorOwedStored:   toNumber(r.tutor_owed_stored),
    tutorBaseUnstored: toNumber(r.tutor_base_unstored),
    discountCalico: toNumber(r.discount_calico),
    sessions:       toNumber(r.sessions),
    wompiGross:     toNumber(r.wompi_gross),
    wompiCount:     toNumber(r.wompi_count),
  }));
}
