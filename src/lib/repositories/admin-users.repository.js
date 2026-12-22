/**
 * Admin Users Repository
 *
 * Read-only aggregate stats for a single user's admin profile page (the
 * "Usuarios" directory). Same conventions as admin-metrics / admin-growth:
 * raw SQL via `$queryRaw` for status breakdowns, DISTINCT counts and the
 * monthly activity series; Decimals coerced to JS numbers here.
 *
 * NOTE: these only return counts/sums, never PII — the user's identity
 * fields are loaded in the service with an explicit safe `select`.
 */

import prisma from '../prisma';
import { PREPAID_JOIN, countedSession } from './metrics-exclusions';

const toNumber = (v) => (v == null ? 0 : Number(v));

/**
 * Session activity where the user is the TUTOR, broken down by status,
 * plus the distinct students they taught and distinct courses they ran.
 */
export async function tutorSessionStats(userId) {
  const rows = await prisma.$queryRaw`
    SELECT
      COUNT(*) FILTER (WHERE status = 'Completed')::int                 AS completed,
      COUNT(*) FILTER (WHERE status = 'Canceled')::int                  AS canceled,
      COUNT(*) FILTER (WHERE status IN ('Pending', 'Accepted'))::int    AS upcoming,
      COUNT(*)::int                                                     AS total,
      COUNT(DISTINCT course_id)::int                                    AS distinct_courses,
      (SELECT COUNT(DISTINCT sp.student_id)
         FROM session_participants sp
         JOIN sessions s2 ON s2.id = sp.session_id
        WHERE s2.tutor_id = ${userId})::int                            AS distinct_students
    FROM sessions
    WHERE tutor_id = ${userId};
  `;
  const r = rows[0] || {};
  return {
    completed:        toNumber(r.completed),
    canceled:         toNumber(r.canceled),
    upcoming:         toNumber(r.upcoming),
    total:            toNumber(r.total),
    distinctCourses:  toNumber(r.distinct_courses),
    distinctStudents: toNumber(r.distinct_students),
  };
}

/**
 * Session activity where the user is the STUDENT (via session_participants),
 * broken down by status, plus distinct tutors and courses.
 */
export async function studentSessionStats(userId) {
  const rows = await prisma.$queryRaw`
    SELECT
      COUNT(*) FILTER (WHERE s.status = 'Completed')::int               AS completed,
      COUNT(*) FILTER (WHERE s.status = 'Canceled')::int                AS canceled,
      COUNT(*) FILTER (WHERE s.status IN ('Pending', 'Accepted'))::int  AS upcoming,
      COUNT(*)::int                                                     AS total,
      COUNT(DISTINCT s.course_id)::int                                  AS distinct_courses,
      COUNT(DISTINCT s.tutor_id)::int                                   AS distinct_tutors
    FROM session_participants sp
    JOIN sessions s ON s.id = sp.session_id
    WHERE sp.student_id = ${userId};
  `;
  const r = rows[0] || {};
  return {
    completed:        toNumber(r.completed),
    canceled:         toNumber(r.canceled),
    upcoming:         toNumber(r.upcoming),
    total:            toNumber(r.total),
    distinctCourses:  toNumber(r.distinct_courses),
    distinctTutors:   toNumber(r.distinct_tutors),
  };
}

/**
 * Paid-payment totals for the user, both as a paying student (spent = what
 * they were actually charged, plus the discounts they got; a prepaid package
 * counts once, by its purchase, and not by its sessions) and as a
 * tutor. What the tutor earned comes in two sums per bucket, for fees.js
 * `tutorOwedFromTotals`: the share stored on each payment
 * (tutor_payout_amount) and, for rows from before it existed, their base.
 *
 * The pending bucket uses the same definition as the payouts queue
 * (paid + payout pending + session Completed), so "Por transferir" here
 * matches what the payouts page will actually pay.
 */
export async function financialStats(userId) {
  const rows = await prisma.$queryRaw`
    SELECT
      x.spent_gross, x.spent_discount, x.spent_payments,
      (SELECT COUNT(*) FROM payments
        WHERE tutor_id = ${userId} AND status = 'paid')::int                                 AS earned_payments,
      e.pending_stored, e.pending_unstored_base, e.paid_out_stored, e.paid_out_unstored_base
    FROM (
      SELECT
        COALESCE(SUM(p.tutor_payout_amount) FILTER (WHERE payable), 0)::float8                AS pending_stored,
        COALESCE(SUM(p.tutor_payout_base)
          FILTER (WHERE payable AND p.tutor_payout_amount IS NULL), 0)::float8               AS pending_unstored_base,
        COALESCE(SUM(p.tutor_payout_amount) FILTER (WHERE paid_out), 0)::float8               AS paid_out_stored,
        COALESCE(SUM(p.tutor_payout_base)
          FILTER (WHERE paid_out AND p.tutor_payout_amount IS NULL), 0)::float8              AS paid_out_unstored_base
      FROM payments p
      JOIN sessions s ON s.id = p.session_id
      CROSS JOIN LATERAL (SELECT
        -- Same rule as payouts.repository.payableSessionWhere.
        (p.tutor_payout_status = 'pending'
          AND NOT EXISTS (SELECT 1 FROM session_no_shows n WHERE n.session_id = s.id AND n.status = 'Reported')
          AND (s.status = 'Completed' OR (s.status = 'Accepted' AND s.end_timestamp < NOW())
            OR (s.status = 'Canceled' AND s.cancellation_rule = 'Late'))) AS payable,
        (p.tutor_payout_status = 'paid')                                                     AS paid_out
      ) b
      WHERE p.tutor_id = ${userId} AND p.status = 'paid'
        AND ${countedSession('s')}
    ) e CROSS JOIN (
      SELECT COALESCE(SUM(c.amount), 0)::float8 AS spent_gross, COALESCE(SUM(c.discount), 0)::float8 AS spent_discount,
        COUNT(*)::int AS spent_payments
      FROM (
        SELECT p.amount, p.discount_amount AS discount FROM payments p
        ${PREPAID_JOIN}
        WHERE p.student_id = ${userId} AND p.status = 'paid' AND pk.id IS NULL
        UNION ALL
        SELECT amount, price_per_hour * committed_minutes / 60 - amount FROM session_packages
        WHERE student_id = ${userId} AND paid_at IS NOT NULL
      ) c
    ) x;
  `;
  const r = rows[0] || {};
  return {
    spentGross:        toNumber(r.spent_gross),
    spentDiscount:     toNumber(r.spent_discount),
    spentPayments:     toNumber(r.spent_payments),
    earnedPayments:    toNumber(r.earned_payments),
    earnedPending: { stored: toNumber(r.pending_stored), unstoredBase: toNumber(r.pending_unstored_base) },
    earnedPaidOut: { stored: toNumber(r.paid_out_stored), unstoredBase: toNumber(r.paid_out_unstored_base) },
  };
}

/**
 * Completed-session counts per month for the last `months` months, split by
 * the user's role in each session (tutor vs student). Returned as two raw
 * arrays; the service stitches them onto a continuous month axis.
 */
export async function monthlyActivity(userId, months = 12) {
  const since = Math.max(1, Math.min(months, 36));
  const [tutorRows, studentRows] = await Promise.all([
    prisma.$queryRaw`
      SELECT DATE_TRUNC('month', start_timestamp) AS month, COUNT(*)::int AS n
      FROM sessions
      WHERE tutor_id = ${userId}
        AND status = 'Completed'
        AND start_timestamp >= DATE_TRUNC('month', NOW()) - ((${since}::int - 1) * INTERVAL '1 month')
      GROUP BY 1 ORDER BY 1;
    `,
    prisma.$queryRaw`
      SELECT DATE_TRUNC('month', s.start_timestamp) AS month, COUNT(*)::int AS n
      FROM session_participants sp
      JOIN sessions s ON s.id = sp.session_id
      WHERE sp.student_id = ${userId}
        AND s.status = 'Completed'
        AND s.start_timestamp >= DATE_TRUNC('month', NOW()) - ((${since}::int - 1) * INTERVAL '1 month')
      GROUP BY 1 ORDER BY 1;
    `,
  ]);
  const map = (rows) => rows.map((r) => ({ month: r.month, n: toNumber(r.n) }));
  return { tutor: map(tutorRows), student: map(studentRows) };
}
