/**
 * Payment Repository
 * Handles database operations for payments (PostgreSQL via Prisma).
 *
 * Model: Payment
 */

import prisma from '../prisma';
import { tutorPayoutAmount } from '@/shared/payments/fees';
import * as couponRepo from './coupon.repository';

// A manual session's payment proof is admin-only, and these reads reach the
// student and the tutor through /api/payments/*. It is read with findBySessionId.
const OMIT_PROOF = { proofS3Key: true, proofUploadedAt: true };

// ===== PAYMENT CRUD =====

/**
 * Build the row for a payment. The money breakdown (see the Payment model)
 * defaults to the no-coupon case: originalAmount = tutorPayoutBase = amount,
 * discountAmount = 0. Callers that applied a coupon pass all four fields.
 * The tutor's share is fixed here, once, from the base and the group
 * surcharge (fees.js tutorPayoutAmount).
 */
function buildPaymentData({
  sessionId,
  studentId,
  tutorId,
  amount,
  originalAmount,
  discountAmount,
  tutorPayoutBase,
  groupSurcharge = 0,
  couponId = null,
  packageId = null,
  status = 'pending',
  wompiId = null,
}) {
  const base = tutorPayoutBase ?? amount;
  const surcharge = groupSurcharge ?? 0;
  return {
    sessionId,
    studentId,
    tutorId,
    amount,
    originalAmount:    originalAmount  ?? amount,
    discountAmount:    discountAmount  ?? 0,
    tutorPayoutBase:   base,
    tutorPayoutAmount: tutorPayoutAmount(base, { groupSurcharge: surcharge }),
    groupSurcharge:    surcharge,
    couponId,
    packageId,
    status,
    wompiId,
  };
}

/**
 * Create a new payment record. Accepts a transaction client to write it
 * together with its session.
 */
export async function create(params, client = prisma) {
  return client.payment.create({ data: buildPaymentData(params) });
}

/**
 * Create a payment AND approve the coupon redemption of its intent, atomically.
 *
 * With `check` (the hold was not a fresh RESERVED one: expired, RELEASED by a
 * later intent of the same user, or missing), the coupon row is locked and
 * `check(usage)` re-validates the limits with the current counters — it
 * throws to abort the whole transaction, so a student who pre-minted several
 * discounted intents cannot pay them all. Without `check`, the slot was
 * already counted when the hold was reserved.
 *
 * The redemption row moves to APPROVED linked to payment + session; if no row
 * exists for the reference it is created directly as APPROVED from `snapshot`
 * so the use is still traceable.
 *
 * @returns {Promise<{ payment: object, outcome: 'approved' | 'created' | 'already-approved' }>}
 */
export async function createWithCouponRedemption(
  params,
  { intentReference, couponId, userId, snapshot = null, check = null },
) {
  return prisma.$transaction(async (tx) => {
    if (typeof check === 'function') {
      await couponRepo.lockCoupon(couponId, tx);
      const usage = await couponRepo.usageSnapshot(
        { couponId, userId, excludeReference: intentReference },
        tx,
      );
      check(usage); // throws → nothing below is committed
    }

    const payment = await tx.payment.create({ data: buildPaymentData(params) });

    const approved = await tx.couponRedemption.updateMany({
      where: { intentReference, status: { not: 'APPROVED' } },
      data: {
        status: 'APPROVED',
        approvedAt: new Date(),
        paymentId: payment.id,
        sessionId: payment.sessionId,
      },
    });
    if (approved.count > 0) return { payment, outcome: 'approved' };

    const existing = await tx.couponRedemption.findUnique({ where: { intentReference } });
    if (existing) return { payment, outcome: 'already-approved' };

    if (snapshot) {
      await tx.couponRedemption.create({
        data: {
          couponId,
          userId,
          intentReference,
          status: 'APPROVED',
          approvedAt: new Date(),
          paymentId: payment.id,
          sessionId: payment.sessionId,
          originalAmount: snapshot.originalAmount,
          discountAmount: snapshot.discountAmount,
          finalAmount: snapshot.finalAmount,
          tutorPayoutBase: snapshot.tutorPayoutBase,
          absorber: snapshot.absorber,
        },
      });
    }
    return { payment, outcome: 'created' };
  });
}

/**
 * Find payment by ID
 */
export async function findById(id) {
  return prisma.payment.findUnique({
    where: { id },
    omit: OMIT_PROOF,
    include: {
      session: true,
      student: { select: { id: true, name: true, email: true } },
      tutor: { select: { id: true, name: true, email: true } },
    },
  });
}

/**
 * Find payment by Wompi ID (for deduplication)
 */
export async function findByWompiId(wompiId) {
  return prisma.payment.findFirst({
    where: { wompiId },
    include: {
      session: true,
      student: { select: { id: true, name: true, email: true } },
      tutor: { select: { id: true, name: true, email: true } },
    },
  });
}

/**
 * Find payment by session ID
 */
export async function findBySessionId(sessionId) {
  return prisma.payment.findFirst({
    where: { sessionId },
    include: {
      session: true,
      student: { select: { id: true, name: true, email: true } },
      tutor: { select: { id: true, name: true, email: true } },
    },
  });
}

/**
 * Find all payments for a student
 */
export async function findByStudentId(studentId, limit = 50) {
  return prisma.payment.findMany({
    where: { studentId },
    omit: OMIT_PROOF,
    include: {
      session: true,
      tutor: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
}

/**
 * Find all payments for a tutor
 */
export async function findByTutorId(tutorId, limit = 50) {
  return prisma.payment.findMany({
    where: { tutorId },
    omit: OMIT_PROOF,
    include: {
      session: true,
      student: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
}

/**
 * Find payments by status
 */
export async function findByStatus(status, limit = 50) {
  return prisma.payment.findMany({
    where: { status },
    include: {
      session: true,
      student: { select: { id: true, name: true, email: true } },
      tutor: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
}

/**
 * Update payment status and wompi_id
 */
export async function updateStatus(id, status, wompiId = null) {
  return prisma.payment.update({
    where: { id },
    data: {
      status,
      ...(wompiId && { wompiId }),
      updatedAt: new Date(),
    },
    include: {
      session: true,
      student: { select: { id: true, name: true, email: true } },
      tutor: { select: { id: true, name: true, email: true } },
    },
  });
}

/**
 * Check if payment already exists for a given Wompi transaction
 * @returns {boolean} True if payment already exists
 */
export async function existsByWompiId(wompiId) {
  if (!wompiId) return false;
  const count = await prisma.payment.count({
    where: { wompiId },
  });
  return count > 0;
}

/**
 * Check if payment already exists for a session
 * @returns {boolean} True if payment already exists
 */
export async function existsBySessionId(sessionId) {
  if (!sessionId) return false;
  const count = await prisma.payment.count({
    where: { sessionId },
  });
  return count > 0;
}

/**
 * Increment tutor's next_payment when a payment is approved.
 * Pass the payment's `tutorPayoutBase` (NOT `amount`): with a Calico-absorbed
 * coupon the tutor is still owed their share of the full list price.
 */
export async function incrementTutorNextPayment(tutorId, amount) {
  return prisma.tutorProfile.update({
    where: { userId: String(tutorId) },
    data: { nextPayment: { increment: amount } },
  });
}

/**
 * Mark a pending manual payment as paid with its proof and credit the tutor's
 * pending balance, atomically. Conditional on `pending`, so two concurrent
 * uploads cannot credit the tutor twice.
 *
 * @returns {Promise<object|null>} the updated payment; null if it was no longer pending
 */
export async function markManualPaymentPaid(paymentId, { tutorId, tutorPayoutBase, proofS3Key }) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: 'pending' },
      data: { status: 'paid', proofS3Key, proofUploadedAt: new Date() },
    });
    if (count === 0) return null;

    await tx.tutorProfile.update({
      where: { userId: String(tutorId) },
      data: { nextPayment: { increment: tutorPayoutBase } },
    });
    return tx.payment.findUnique({ where: { id: paymentId } });
  });
}

/**
 * Move amount from next_payment to total_earning when tutor is manually paid
 */
export async function moveTutorPaymentToEarning(tutorId, amount) {
  return prisma.tutorProfile.update({
    where: { userId: String(tutorId) },
    data: {
      nextPayment: { decrement: amount },
      totalEarning: { increment: amount },
    },
  });
}

/**
 * Convert a courtesy payment (100 % coupon: amount 0, no Wompi id) into the
 * real charge collected by Wompi under `wompiId`, atomically:
 *   amount = tutorPayoutBase = originalAmount, discountAmount 0, couponId
 *   null, wompiId linked; the coupon redemption is RELEASED and detached so
 *   the coupon no longer counts as a discount Calico absorbed. The base can
 *   change (a shared 100 % coupon left it at 0): then the tutor's share is
 *   fixed again from the list price with today's rule; otherwise it keeps the
 *   share stored when the payment was created.
 * The caller has already verified the transaction with Wompi.
 *
 * @returns {Promise<{ payment: object, releasedRedemptions: number }>}
 */
export async function recordExternalCharge({ paymentId, wompiId }) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!current) {
      const err = new Error('Payment not found');
      err.code = 'NOT_FOUND';
      throw err;
    }
    const listPrice = current.originalAmount;
    const baseChanged = Number(current.tutorPayoutBase) !== Number(listPrice);
    const payment = await tx.payment.update({
      where: { id: paymentId },
      data: {
        amount: listPrice,
        discountAmount: 0,
        tutorPayoutBase: listPrice,
        tutorPayoutAmount: baseChanged
          ? tutorPayoutAmount(listPrice, { groupSurcharge: current.groupSurcharge })
          : current.tutorPayoutAmount,
        couponId: null,
        wompiId,
      },
    });
    const released = await tx.couponRedemption.updateMany({
      where: { paymentId },
      data: { status: 'RELEASED', releasedAt: new Date(), paymentId: null },
    });
    return { payment, releasedRedemptions: released.count };
  });
}
