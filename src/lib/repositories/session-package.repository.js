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
      session: { select: { id: true, status: true, cancellationRule: true, startTimestamp: true, endTimestamp: true } },
    },
    orderBy: { session: { startTimestamp: 'asc' } },
  },
};

export { DROPPED_SESSION_STATUSES };

export async function create(data) {
  return prisma.sessionPackage.create({ data, select: PACKAGE_SELECT });
}

export async function findById(id) {
  return prisma.sessionPackage.findUnique({ where: { id }, select: PACKAGE_SELECT });
}

/** Every manual package, active ones first, newest first. */
export async function findAllManual() {
  return prisma.sessionPackage.findMany({
    where: { paidAt: null },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    select: PACKAGE_SELECT,
  });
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
  return prisma.sessionPackage.findUnique({ where: { wompiId }, select: PACKAGE_SELECT });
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
  return pkg;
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

/** Delete a package that never got a payment (a booking that failed right after creating it). */
export async function deleteIfUnused(id) {
  await prisma.sessionPackage.deleteMany({ where: { id, payments: { none: {} } } });
}
