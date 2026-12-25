/**
 * Admin Metrics Repository
 *
 * Read-only aggregate queries for the admin dashboard. Uses Prisma
 * `$queryRaw` for time-bucketed series with `DATE_TRUNC` because Prisma's
 * groupBy doesn't support date truncation.
 *
 * All amounts are returned as JS numbers (Prisma serialises Decimals to
 * strings; we coerce here) so the API layer doesn't need to think about it.
 *
 * Test courses (metrics-exclusions.js) are left out of every query that
 * reads sessions or payments, except the operations listing when asked to
 * include them (`operationsSessions` with `includeTest`).
 */

import { Prisma } from '../../generated/prisma';
import prisma from '../prisma';
import {
  countedSession, heldSession, COUNTED_SESSION_WHERE, COUNTED_EVENT_WHERE, PREPAID_JOIN, WOMPI_COUNT, WOMPI_GROSS,
} from './metrics-exclusions';
import { UNREVIEWED_ALERT } from './session-chat.repository';
import { prepaidWompiShare } from '@/shared/payments/prepaid-package';
import { paidFromPackage } from '@/shared/sessions/cancellation';

// ─── Helpers ────────────────────────────────────────────────────────────

const toNumber = (v) => (v == null ? 0 : Number(v));
const toNullableNumber = (v) => (v == null ? null : Number(v));

// ─── KPIs ───────────────────────────────────────────────────────────────

/** Sessions held since the start of the current ISO week (Monday). */
export async function sessionsThisWeek() {
  const rows = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS n
    FROM sessions s
    WHERE ${heldSession('s')}
      AND s.start_timestamp >= DATE_TRUNC('week', NOW())
      AND ${countedSession('s')};
  `;
  return toNumber(rows[0]?.n);
}

/**
 * Gross revenue (sum of `payments.amount`) for the current calendar month.
 * This is the platform volume — what students paid in total. The Calico
 * NET earning is computed in the service layer via `aggregateFinancials`.
 */
export async function revenueThisMonth() {
  const rows = await prisma.$queryRaw`
    SELECT COALESCE(SUM(p.amount), 0)::float8 AS total
    FROM payments p
    JOIN sessions s ON s.id = p.session_id
    WHERE p.status = 'paid'
      AND p.created_at >= DATE_TRUNC('month', NOW())
      -- A paid session that was canceled or rejected earns nothing.
      AND s.status NOT IN ('Canceled', 'Rejected')
      AND ${countedSession('s')};
  `;
  return toNumber(rows[0]?.total);
}

/**
 * Every paid payment of the current month with its money breakdown, so the
 * service can apply the fee math from `src/shared/payments/fees.js`:
 * `amount` (charged, what Wompi's fee applies to), `originalAmount` (list
 * price), `discountAmount`, `tutorPayoutBase` (what the tutor's share is
 * computed on — the list price when Calico absorbed a coupon),
 * `tutorPayoutAmount` (the tutor's share stored on the payment; null on rows
 * from before it existed), `viaWompi` (false for manual sessions: no
 * gateway, no Wompi fee) and `wompiFee` only on sessions of a prepaid package:
 * their part of the fee of the purchase.
 */
export async function paidPaymentsThisMonth() {
  const rows = await prisma.$queryRaw`
    SELECT
      p.amount::float8            AS amount,
      p.original_amount::float8   AS original_amount,
      p.discount_amount::float8   AS discount_amount,
      p.tutor_payout_base::float8 AS tutor_payout_base,
      p.tutor_payout_amount::float8 AS tutor_payout_amount,
      (p.wompi_id IS NOT NULL)    AS via_wompi,
      pk.amount::float8           AS package_amount
    FROM payments p
    JOIN sessions s ON s.id = p.session_id
    ${PREPAID_JOIN}
    WHERE p.status = 'paid'
      AND p.created_at >= DATE_TRUNC('month', NOW())
      -- A paid session that was canceled or rejected earns nothing.
      AND s.status NOT IN ('Canceled', 'Rejected')
      AND ${countedSession('s')};
  `;
  return rows.map((r) => ({
    amount:          toNumber(r.amount),
    originalAmount:  toNumber(r.original_amount),
    discountAmount:  toNumber(r.discount_amount),
    tutorPayoutBase: toNumber(r.tutor_payout_base),
    tutorPayoutAmount: toNullableNumber(r.tutor_payout_amount),
    viaWompi:        Boolean(r.via_wompi),
    ...(r.package_amount == null ? {} : { wompiFee: prepaidWompiShare(toNumber(r.amount), r.package_amount) }),
  }));
}

/** Distinct tutors who taught at least one session in the last N days. */
export async function activeTutorsCount({ days = 30 } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT COUNT(DISTINCT s.tutor_id)::int AS n
    FROM sessions s
    WHERE ${heldSession('s')}
      AND s.start_timestamp >= NOW() - (${days}::int * INTERVAL '1 day')
      AND ${countedSession('s')};
  `;
  return toNumber(rows[0]?.n);
}

/** Number of tutor applications still awaiting review. */
export async function pendingApplicationsCount() {
  return prisma.tutorApplication.count({ where: { status: 'Pending' } });
}

// ─── Time series ────────────────────────────────────────────────────────

/**
 * Weekly session counts for the last `weeks` weeks: held (`completed`), canceled
 * and still to happen (`upcoming`). An accepted session moves from upcoming to
 * completed when it ends. Buckets start on Monday (DATE_TRUNC's default).
 */
export async function sessionsByWeek({ weeks = 12 } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT
      DATE_TRUNC('week', start_timestamp)                                    AS week_start,
      COUNT(*) FILTER (WHERE ${heldSession('s')})::int                       AS completed,
      COUNT(*) FILTER (WHERE status = 'Canceled')::int                       AS canceled,
      COUNT(*) FILTER (WHERE status = 'Pending'
                          OR (status = 'Accepted' AND end_timestamp >= NOW()))::int AS upcoming
    FROM sessions s
    WHERE s.start_timestamp >= NOW() - (${weeks}::int * INTERVAL '1 week')
      AND ${countedSession('s')}
    GROUP BY 1
    ORDER BY 1;
  `;
  return rows.map((r) => ({
    weekStart: r.week_start,
    completed: toNumber(r.completed),
    canceled:  toNumber(r.canceled),
    upcoming:  toNumber(r.upcoming),
  }));
}

/**
 * Monthly revenue series for the last `months` months.
 * Returns the SQL sums the fee math needs (fees.js applies the split):
 *   gross          Σ amount            — charged (Wompi's fee applies here)
 *   listGross      Σ original_amount   — list price before coupons
 *   discount       Σ discount_amount
 *   tutorBase      Σ tutor_payout_base — base of the tutor's share
 *   tutorOwedStored   Σ tutor_payout_amount — the tutor's share stored on the rows
 *   tutorBaseUnstored Σ tutor_payout_base of rows without it (before 2026-12-21)
 *   discountCalico Σ (tutor_payout_base − amount) — discount Calico absorbed
 *   wompiGross / wompiCount — Σ amount / count of the Wompi charges (manual
 *                  sessions and free bookings carry no gateway fee; a session of
 *                  a prepaid package, its fraction of the purchase's)
 */
export async function revenueByMonth({ months = 12 } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT
      DATE_TRUNC('month', p.created_at)                        AS month_start,
      COALESCE(SUM(p.amount), 0)::float8                       AS gross,
      COALESCE(SUM(p.original_amount), 0)::float8              AS list_gross,
      COALESCE(SUM(p.discount_amount), 0)::float8              AS discount,
      COALESCE(SUM(p.tutor_payout_base), 0)::float8            AS tutor_base,
      COALESCE(SUM(p.tutor_payout_amount), 0)::float8          AS tutor_owed_stored,
      COALESCE(SUM(p.tutor_payout_base) FILTER (WHERE p.tutor_payout_amount IS NULL), 0)::float8 AS tutor_base_unstored,
      COALESCE(SUM(p.tutor_payout_base - p.amount), 0)::float8 AS discount_calico,
      COUNT(*)::int                                            AS payments_count,
      COALESCE(${WOMPI_GROSS}, 0)::float8                      AS wompi_gross,
      COALESCE(${WOMPI_COUNT}, 0)::float8                      AS wompi_count
    FROM payments p
    JOIN sessions s ON s.id = p.session_id
    ${PREPAID_JOIN}
    WHERE p.status = 'paid'
      AND p.created_at >= NOW() - (${months}::int * INTERVAL '1 month')
      AND s.status NOT IN ('Canceled', 'Rejected')
      AND ${countedSession('s')}
    GROUP BY 1
    ORDER BY 1;
  `;
  return rows.map((r) => ({
    monthStart:     r.month_start,
    gross:          toNumber(r.gross),
    listGross:      toNumber(r.list_gross),
    discount:       toNumber(r.discount),
    tutorBase:      toNumber(r.tutor_base),
    tutorOwedStored:   toNumber(r.tutor_owed_stored),
    tutorBaseUnstored: toNumber(r.tutor_base_unstored),
    discountCalico: toNumber(r.discount_calico),
    paymentsCount:  toNumber(r.payments_count),
    wompiGross:     toNumber(r.wompi_gross),
    wompiCount:     toNumber(r.wompi_count),
  }));
}

// ─── Period (metrics page) ──────────────────────────────────────────────
// Every session counts on the day it is given, in Bogotá time, and carries the
// money of its paid payments with it (canceled ones carry none). Columns are
// `timestamp without time zone` holding UTC, hence the double AT TIME ZONE.

const BUCKET_SQL = { week: 'week', month: 'month' };

/** Shared CTE: the paid money of each session, with the sums fees.js needs. */
const PAID_BY_SESSION = (raw) => raw`
  SELECT p.session_id,
         SUM(p.amount)                                   AS gross,
         SUM(p.original_amount)                          AS list_gross,
         SUM(p.discount_amount)                          AS discount,
         SUM(p.tutor_payout_base)                        AS tutor_base,
         SUM(p.tutor_payout_amount)                      AS tutor_owed_stored,
         SUM(p.tutor_payout_base) FILTER (WHERE p.tutor_payout_amount IS NULL) AS tutor_base_unstored,
         SUM(p.tutor_payout_base - p.amount)             AS discount_calico,
         COUNT(*)                                        AS payments_count,
         ${WOMPI_GROSS} AS wompi_gross,
         ${WOMPI_COUNT} AS wompi_count
  FROM payments p
  ${PREPAID_JOIN}
  WHERE p.status = 'paid'
  GROUP BY p.session_id`;

const MONEY_COLUMNS = (raw) => raw`
  COALESCE(SUM(pay.gross), 0)::float8           AS gross,
  COALESCE(SUM(pay.list_gross), 0)::float8      AS list_gross,
  COALESCE(SUM(pay.discount), 0)::float8        AS discount,
  COALESCE(SUM(pay.tutor_base), 0)::float8      AS tutor_base,
  COALESCE(SUM(pay.tutor_owed_stored), 0)::float8   AS tutor_owed_stored,
  COALESCE(SUM(pay.tutor_base_unstored), 0)::float8 AS tutor_base_unstored,
  COALESCE(SUM(pay.discount_calico), 0)::float8 AS discount_calico,
  COALESCE(SUM(pay.payments_count), 0)::int     AS payments_count,
  COALESCE(SUM(pay.wompi_gross), 0)::float8     AS wompi_gross,
  COALESCE(SUM(pay.wompi_count), 0)::float8     AS wompi_count`;

const moneyOf = (r) => ({
  gross:          toNumber(r.gross),
  listGross:      toNumber(r.list_gross),
  discount:       toNumber(r.discount),
  tutorBase:      toNumber(r.tutor_base),
  tutorOwedStored:   toNumber(r.tutor_owed_stored),
  tutorBaseUnstored: toNumber(r.tutor_base_unstored),
  discountCalico: toNumber(r.discount_calico),
  paymentsCount:  toNumber(r.payments_count),
  wompiGross:     toNumber(r.wompi_gross),
  wompiCount:     toNumber(r.wompi_count),
});

/**
 * Sessions given in [from, to) (real instants), grouped by Bogotá bucket,
 * phase and kind:
 *   phase    held      Completed, or Accepted and already over
 *            upcoming  Accepted not over yet, or Pending not started yet
 *            canceled  Canceled, Rejected, or Pending whose start passed
 *                      without a tutor confirming it (money left out)
 *   kind     manual (recorded by an admin) | group | individual
 * Each row carries the session count, the hours and the money sums.
 */
export async function periodSessionRows({ from, to, bucket = 'week' }) {
  const unit = Prisma.raw(`'${BUCKET_SQL[bucket] ?? 'week'}'`);
  const rows = await prisma.$queryRaw`
    WITH pay AS (${PAID_BY_SESSION(Prisma.sql)})
    SELECT
      to_char(DATE_TRUNC(${unit}, (s.start_timestamp AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota'), 'YYYY-MM-DD') AS bucket,
      CASE
        WHEN ${heldSession('s')} THEN 'held'
        WHEN s.status = 'Accepted' OR (s.status = 'Pending' AND s.start_timestamp >= NOW() AT TIME ZONE 'UTC') THEN 'upcoming'
        ELSE 'canceled'
      END AS phase,
      CASE
        WHEN s.source <> 'Platform' THEN 'manual'
        WHEN s.session_type = 'Group' THEN 'group'
        ELSE 'individual'
      END AS kind,
      COUNT(*)::int AS sessions,
      COALESCE(SUM(EXTRACT(EPOCH FROM (s.end_timestamp - s.start_timestamp)) / 3600), 0)::float8 AS hours,
      ${MONEY_COLUMNS(Prisma.sql)}
    FROM sessions s
    LEFT JOIN pay ON pay.session_id = s.id
    WHERE s.start_timestamp >= ${from}
      AND s.start_timestamp <  ${to}
      AND ${countedSession('s')}
    GROUP BY 1, 2, 3
    ORDER BY 1;
  `;
  return rows.map((r) => ({
    bucket:   r.bucket,
    phase:    r.phase,
    kind:     r.kind,
    sessions: toNumber(r.sessions),
    hours:    toNumber(r.hours),
    ...moneyOf(r),
  }));
}

/**
 * Courses and tutors behind the sessions HELD in [from, to): sessions, hours
 * and money sums for each, so the service can rank by count or by Calico net.
 * Tutors also carry their public rating (tutor_profiles).
 * @param {'course'|'tutor'} by
 */
export async function periodRanking({ from, to, by, limit = 50 }) {
  const group = by === 'tutor'
    ? Prisma.sql`u.id, u.name, tp.review, tp.num_review`
    : Prisma.sql`c.id, c.code, c.name`;
  const select = by === 'tutor'
    ? Prisma.sql`u.id, u.name, NULL::text AS code, tp.review::float8 AS rating, tp.num_review::int AS num_reviews`
    : Prisma.sql`c.id, c.name, c.code, NULL::float8 AS rating, 0 AS num_reviews`;
  const rows = await prisma.$queryRaw`
    WITH pay AS (${PAID_BY_SESSION(Prisma.sql)})
    SELECT
      ${select},
      COUNT(*)::int AS sessions,
      COALESCE(SUM(EXTRACT(EPOCH FROM (s.end_timestamp - s.start_timestamp)) / 3600), 0)::float8 AS hours,
      ${MONEY_COLUMNS(Prisma.sql)}
    FROM sessions s
    JOIN courses c ON c.id = s.course_id
    JOIN users u   ON u.id = s.tutor_id
    LEFT JOIN tutor_profiles tp ON tp.user_id = u.id
    LEFT JOIN pay ON pay.session_id = s.id
    WHERE ${heldSession('s')}
      AND s.start_timestamp >= ${from}
      AND s.start_timestamp <  ${to}
      AND ${countedSession('s')}
    GROUP BY ${group}
    ORDER BY sessions DESC
    LIMIT ${limit}::int;
  `;
  return rows.map((r) => ({
    id:       r.id,
    name:     r.name,
    code:     r.code ?? null,
    rating:   r.rating != null ? toNumber(r.rating) : null,
    numReviews: toNumber(r.num_reviews),
    sessions: toNumber(r.sessions),
    hours:    toNumber(r.hours),
    ...moneyOf(r),
  }));
}

// ─── Repasos (events) ───────────────────────────────────────────────────

/**
 * Published events (repasos) dated in [since, until) — `until` null = no
 * upper bound, so upcoming ones come too — with what the earnings policy
 * (src/lib/payments/event-earnings.js) needs: dates, tutors in order, what
 * each CONFIRMED student paid in confirmation order, every Wompi charge of
 * the event (the gateway keeps its fee on refunds too, the same rule as
 * eventPaymentTotals) and the tutor payouts already recorded. Drafts and
 * canceled events earn nothing and are left out. Explicit selects only.
 */
export async function eventEarningsRows({ since, until = null }) {
  const events = await prisma.event.findMany({
    where: {
      status: 'Published',
      startsAt: { gte: since, ...(until ? { lt: until } : {}) },
      ...COUNTED_EVENT_WHERE,
    },
    orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
    select: {
      id:               true,
      slug:             true,
      title:            true,
      startsAt:         true,
      endsAt:           true,
      sessions:         true,
      price:            true,
      tutorMinPayout:   true,
      earningsRule:     true,
      tutorsUnpaid:     true,
      requiresApproval: true,
      course:  { select: { code: true, name: true } },
      tutors:  { orderBy: { position: 'asc' }, select: { tutor: { select: { id: true, name: true, tutorProfile: { select: { llave: true } } } } } },
      registrations: {
        where:   { status: 'Confirmed' },
        orderBy: [{ confirmedAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }],
        select:  { finalAmount: true },
      },
      tutorPayouts: { select: { tutorId: true, amount: true } },
    },
  });
  if (events.length === 0) return [];

  const charges = await prisma.eventPayment.findMany({
    where:  { registration: { eventId: { in: events.map((e) => e.id) } } },
    select: { amount: true, registration: { select: { eventId: true } } },
  });
  const chargesByEvent = new Map();
  for (const c of charges) {
    const list = chargesByEvent.get(c.registration.eventId) ?? [];
    list.push(toNumber(c.amount));
    chargesByEvent.set(c.registration.eventId, list);
  }

  return events.map(({ tutors, registrations, tutorPayouts, price, tutorMinPayout, ...e }) => ({
    ...e,
    price:            toNumber(price),
    tutorMinPayout:   tutorMinPayout == null ? null : toNumber(tutorMinPayout),
    tutors:           tutors.map((t) => t.tutor),
    confirmedAmounts: registrations.map((r) => toNumber(r.finalAmount)),
    wompiCharges:     chargesByEvent.get(e.id) ?? [],
    tutorPayouts:     tutorPayouts.map((p) => ({ tutorId: p.tutorId, amount: toNumber(p.amount) })),
  }));
}

// ─── History ────────────────────────────────────────────────────────────

const LATEST_FIRST = [{ startTimestamp: 'desc' }, { id: 'asc' }];
const SOONEST_FIRST = [{ startTimestamp: 'asc' }, { id: 'asc' }];

const HISTORY_SELECT = {
  id:             true,
  status:         true,
  source:         true,
  startTimestamp: true,
  endTimestamp:   true,
  createdAt:      true,
  cancelledAt:    true,
  course:       { select: { code: true, name: true } },
  tutor:        { select: { id: true, name: true } },
  participants: { select: { student: { select: { id: true, name: true, kind: true } } } },
  payments: {
    select: {
      amount:          true,
      originalAmount:  true,
      discountAmount:  true,
      tutorPayoutBase: true,
      tutorPayoutAmount: true,
      status:          true,
      createdAt:       true,
      wompiId:         true,
      package:         { select: { paidAt: true } },
    },
  },
  _count: { select: { materials: true } },
};

/** One page of sessions plus the total matching `where`, payments as numbers. */
async function sessionPage({ where, orderBy, select, limit, offset }) {
  const [rows, total] = await Promise.all([
    prisma.session.findMany({ where, orderBy, skip: offset, take: limit, select }),
    prisma.session.count({ where }),
  ]);
  return {
    total,
    rows: rows.map(({ participants, payments, _count, ...s }) => ({
      ...s,
      materialsCount: _count?.materials ?? 0,
      students: participants.map((p) => p.student),
      payments: payments.map((p) => ({
        amount:          toNumber(p.amount),
        originalAmount:  toNumber(p.originalAmount),
        discountAmount:  toNumber(p.discountAmount),
        tutorPayoutBase: toNumber(p.tutorPayoutBase),
        tutorPayoutAmount: toNullableNumber(p.tutorPayoutAmount),
        status:          p.status,
        createdAt:       p.createdAt,
        viaWompi:        p.wompiId != null, // the id itself never leaves the repository
        fromPackage:     paidFromPackage(p),
      })),
    })),
  };
}

// ─── Operations (admin "Tutorías" page) ─────────────────────────────────
// Not a metric: the operations listing shows test-course sessions too when
// `includeTest` is set, and adds what the team needs to act on a session
// (contact emails, Meet link, cancellation details).

const OPERATIONS_SELECT = {
  ...HISTORY_SELECT,
  course:             { select: { id: true, code: true, name: true } },
  googleMeetLink:     true,
  cancellationReason: true,
  cancelledBy:        true,
  noShows:      { where: { status: 'Reported' }, select: { id: true } },
  chatMessages: { where: UNREVIEWED_ALERT, select: { id: true }, take: 1 },
  tutor:        { select: { id: true, name: true, email: true } },
  participants: { select: { student: { select: { id: true, name: true, email: true, kind: true } } } },
};

const contains = (q) => ({ contains: q, mode: 'insensitive' });

/**
 * Prisma `where` for the operations listing. Every filter is optional and
 * they combine with AND:
 *   statuses     SessionStatusEnum values (empty = all)
 *   from / to    start instant range, `to` exclusive
 *   search       case-insensitive match on student or tutor name/email,
 *                course code or name
 *   upcoming     start ≥ `now`
 *   missingMeet  Accepted sessions without a Meet link
 *   noShow       sessions with a no-show report nobody has decided
 *   chatAlert    sessions with a chat alert nobody has reviewed
 *   includeTest  false = leave test courses out (COUNTED_SESSION_WHERE), except
 *                with chatAlert: it must list everything Inicio counts
 */
export function operationsWhere(filters = {}, now = new Date()) {
  const { statuses = [], from = null, to = null, search = '', upcoming = false, missingMeet = false, noShow = false, chatAlert = false, includeTest = false } = filters;
  const and = [];
  if (!includeTest && !chatAlert) and.push(COUNTED_SESSION_WHERE);
  if (statuses.length > 0) and.push({ status: { in: statuses } });
  if (from) and.push({ startTimestamp: { gte: from } });
  if (to) and.push({ startTimestamp: { lt: to } });
  if (upcoming) and.push({ startTimestamp: { gte: now } });
  if (missingMeet) and.push({ status: 'Accepted', OR: [{ googleMeetLink: null }, { googleMeetLink: '' }] });
  if (noShow) and.push({ noShows: { some: { status: 'Reported' } } });
  if (chatAlert) and.push({ chatMessages: { some: UNREVIEWED_ALERT } });
  const q = search.trim();
  if (q) {
    and.push({
      OR: [
        { participants: { some: { student: { OR: [{ name: contains(q) }, { email: contains(q) }] } } } },
        { tutor: { OR: [{ name: contains(q) }, { email: contains(q) }] } },
        { course: { OR: [{ code: contains(q) }, { name: contains(q) }] } },
      ],
    });
  }
  return { AND: and };
}

/**
 * One page of the operations listing: latest start first, or soonest first
 * with `upcoming`. Same row shape as `sessionHistory` plus the fields of
 * OPERATIONS_SELECT. Explicit selects only, never credentials.
 */
export async function operationsSessions({ filters = {}, now = new Date(), limit = 25, offset = 0 } = {}) {
  return sessionPage({
    where:   operationsWhere(filters, now),
    orderBy: filters.upcoming ? SOONEST_FIRST : LATEST_FIRST,
    select:  OPERATIONS_SELECT,
    limit,
    offset,
  });
}

// ─── Rankings ───────────────────────────────────────────────────────────

/**
 * Most-requested courses in the last `days` days, ordered by sessions held.
 */
export async function topCourses({ days = 30, limit = 10 } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT
      c.id,
      c.code,
      c.name,
      COUNT(s.id)::int AS sessions
    FROM sessions s
    JOIN courses c ON c.id = s.course_id
    WHERE ${heldSession('s')}
      AND s.start_timestamp >= NOW() - (${days}::int * INTERVAL '1 day')
      AND ${countedSession('s')}
    GROUP BY c.id, c.code, c.name
    ORDER BY sessions DESC
    LIMIT ${limit}::int;
  `;
  return rows.map((r) => ({
    id:       r.id,
    code:     r.code,
    name:     r.name,
    sessions: toNumber(r.sessions),
  }));
}

/**
 * Top tutors by sessions held in the last `days` days. Joins to the
 * user record for name/email and to tutor_profiles for rating.
 */
export async function topTutors({ days = 30, limit = 10 } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT
      u.id,
      u.name,
      u.email,
      tp.review::float8     AS rating,
      tp.num_review::int    AS num_reviews,
      COUNT(s.id)::int      AS sessions
    FROM sessions s
    JOIN users u           ON u.id = s.tutor_id
    LEFT JOIN tutor_profiles tp ON tp.user_id = u.id
    WHERE ${heldSession('s')}
      AND s.start_timestamp >= NOW() - (${days}::int * INTERVAL '1 day')
      AND ${countedSession('s')}
    GROUP BY u.id, u.name, u.email, tp.review, tp.num_review
    ORDER BY sessions DESC
    LIMIT ${limit}::int;
  `;
  return rows.map((r) => ({
    id:         r.id,
    name:       r.name,
    email:      r.email,
    rating:     r.rating != null ? toNumber(r.rating) : null,
    numReviews: toNumber(r.num_reviews),
    sessions:   toNumber(r.sessions),
  }));
}
