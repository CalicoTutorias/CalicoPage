/**
 * Session Package Repository
 * Prisma wrappers for SessionPackage: los paquetes manuales (session-package.service,
 * `paidAt` NULL) y los prepagados que se compran en la página
 * (package-checkout.service). Matemática en src/shared/payments/package-math.js
 * y prepaid-package.js.
 *
 * Models: SessionPackage, Payment (packageId)
 */

import prisma from '../prisma';
import { withCourseLabel, withCourseLabels } from './course-label';

/** Sessions that no longer use hours of the package. */
const DROPPED_SESSION_STATUSES = ['Canceled', 'Rejected'];

const PACKAGE_SELECT = {
  id: true,
  committedMinutes: true,
  discountPercent: true,
  tutorSharePercent: true,
  status: true,
  notes: true,
  createdAt: true,
  closedAt: true,
  usedMinutes: true,
  settlementAmount: true,
  pricePerHour: true,
  amount: true,
  paidAt: true,
  expiresAt: true,
  closeReason: true,
  refundStatus: true,
  refundAmount: true,
  refundMethod: true,
  forfeitedAmount: true,
  student: { select: { id: true, name: true, email: true, kind: true } },
  tutor: { select: { id: true, name: true } },
  course: { select: { id: true, code: true, name: true } },
  payments: {
    select: {
      id: true,
      amount: true,
      originalAmount: true,
      discountAmount: true,
      tutorPayoutBase: true,
      status: true,
      session: { select: { id: true, status: true, cancellationRule: true, startTimestamp: true, endTimestamp: true, noShows: { select: { status: true } } } },
    },
    orderBy: { session: { startTimestamp: 'asc' } },
  },
};

export { DROPPED_SESSION_STATUSES };

export async function create(data) {
  return withCourseLabel(await prisma.sessionPackage.create({ data, select: PACKAGE_SELECT }));
}

export async function findById(id) {
  return withCourseLabel(await prisma.sessionPackage.findUnique({ where: { id }, select: PACKAGE_SELECT }));
}

/** Every manual package, active ones first, newest first. */
export async function findAllManual() {
  return prisma.sessionPackage.findMany({
    where: { paidAt: null },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    select: PACKAGE_SELECT,
  });
}

/** The prepaid packages of a student, active ones first, newest first. */
export async function findPrepaidByStudent(studentId) {
  return withCourseLabels(await prisma.sessionPackage.findMany({
    where: { studentId, paidAt: { not: null } },
    orderBy: [{ status: 'asc' }, { paidAt: 'desc' }],
    select: PACKAGE_SELECT,
  }));
}

/**
 * Every prepaid package for the admin, active ones first, newest first.
 * @param {{ status?: 'ACTIVE'|'CLOSED', search?: string, limit: number, offset: number }} query
 */
export async function findPrepaidPage({ status, search, limit, offset }) {
  const contains = { contains: search, mode: 'insensitive' };
  const where = {
    paidAt: { not: null },
    ...(status ? { status } : {}),
    ...(search ? { OR: [
      { student: { name: contains } }, { student: { email: contains } }, { tutor: { name: contains } },
      { course: { name: contains } }, { course: { code: contains } },
    ] } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.sessionPackage.findMany({
      where, orderBy: [{ status: 'asc' }, { paidAt: 'desc' }, { id: 'asc' }], take: limit, skip: offset, select: PACKAGE_SELECT,
    }),
    prisma.sessionPackage.count({ where }),
  ]);
  return { items, total };
}

/**
 * The package as it is now, held until the transaction ends. Writing the row is
 * what makes a concurrent booking of the same package fail with P2034 instead of
 * reading the balance as it was before this one.
 */
export async function lockForBooking(tx, id) {
  return tx.sessionPackage.update({ where: { id }, data: { updatedAt: new Date() }, select: PACKAGE_SELECT });
}

export async function findByWompiId(wompiId) {
  return withCourseLabel(await prisma.sessionPackage.findUnique({ where: { wompiId }, select: PACKAGE_SELECT }));
}

/**
 * A prepaid package and its consumed payment intent, both or neither.
 * `wompi_id` and `intent_reference` are unique: when two requests confirm the
 * same charge at once, the second one waits for the first and fails with P2002.
 */
export async function createPrepaid(data) {
  const [pkg] = await prisma.$transaction([
    prisma.sessionPackage.create({ data, select: PACKAGE_SELECT }),
    prisma.paymentIntent.update({ where: { reference: data.intentReference }, data: { consumedAt: data.paidAt } }),
  ]);
  return withCourseLabel(pkg);
}

/**
 * Close only if still ACTIVE: answers whether this call made the move, so two
 * admins closing at once cannot both record a settlement.
 */
export async function closeIfActive(id, { closedById, usedMinutes, settlementAmount }) {
  const { count } = await prisma.sessionPackage.updateMany({
    where: { id, status: 'ACTIVE' },
    data: { status: 'CLOSED', closedAt: new Date(), closedById, usedMinutes, settlementAmount },
  });
  return count === 1;
}

// ─── Prepaid packages: expiry, refund and change of tutor ───────────────

const ACTIVE_PREPAID = { paidAt: { not: null }, status: 'ACTIVE' };

/** Prepaid packages that expire between `now` and `until` and whose student was not told yet. */
export async function findToRemind({ now, until, limit = 200 }) {
  return withCourseLabels(await prisma.sessionPackage.findMany({
    where: { ...ACTIVE_PREPAID, expiryRemindedAt: null, expiresAt: { gt: now, lte: until } },
    orderBy: { expiresAt: 'asc' },
    take: limit,
    select: PACKAGE_SELECT,
  }));
}

/** @returns {Promise<boolean>} false when another run already took this reminder. */
export async function markReminded(id, now) {
  const { count } = await prisma.sessionPackage.updateMany({
    where: { id, ...ACTIVE_PREPAID, expiryRemindedAt: null }, data: { expiryRemindedAt: now },
  });
  return count === 1;
}

/** Ids of the prepaid packages still open that expired before `expiredBefore`. */
export async function findExpiredIds({ expiredBefore, limit = 200 }) {
  const rows = await prisma.sessionPackage.findMany({
    where: { ...ACTIVE_PREPAID, expiresAt: { lte: expiredBefore } },
    orderBy: { expiresAt: 'asc' },
    take: limit,
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/**
 * Changes a package with nobody booking on it meanwhile: `decide(pkg)` gets it
 * as it is once locked and answers what to write; when it throws, nothing is
 * written. A booking that was waiting fails with P2034, retries and finds the
 * package already changed.
 */
export async function updateLocked(id, decide) {
  return withCourseLabel(await prisma.$transaction(async (tx) => {
    const data = decide(await lockForBooking(tx, id));
    return tx.sessionPackage.update({ where: { id }, data, select: PACKAGE_SELECT });
  }));
}

/** @returns {Promise<boolean>} false when it was already chosen or nothing is owed. */
export async function setRefundMethod(id, { refundMethod, refundMethodDetails }) {
  const { count } = await prisma.sessionPackage.updateMany({
    where: { id, refundStatus: 'Pending', refundMethod: null }, data: { refundMethod, refundMethodDetails },
  });
  return count === 1;
}

/** Delete a package that never got a payment (a booking that failed right after creating it). */
export async function deleteIfUnused(id) {
  await prisma.sessionPackage.deleteMany({ where: { id, payments: { none: {} } } });
}
