/**
 * Prepaid package checkout (plan F5-B): a student buys N hours with ONE tutor
 * in ONE course, pays them in a single Wompi charge and books them later.
 *
 * `startPurchase` prices the package on the server and freezes everything in
 * the PaymentIntent; `fulfilPaidPackage` creates the package from that snapshot
 * once Wompi approves (webhook, confirm-payment, sweeper and admin reconcile,
 * through payments/checkout.js). Money rules: src/shared/payments/prepaid-package.js.
 */

import * as Sentry from '@sentry/nextjs';
import { waitUntil } from '@vercel/functions';
import * as academicRepo from '../repositories/academic.repository';
import * as availabilityRepo from '../repositories/availability.repository';
import * as packageRepo from '../repositories/session-package.repository';
import * as paymentIntentRepo from '../repositories/payment-intent.repository';
import * as userRepo from '../repositories/user.repository';
import * as notificationService from './notification.service';
import * as WompiService from './wompi.service';
import { pricePerHour } from '@/shared/payments/session-amount';
import { MINUTES_PER_HOUR, acceptsPackages } from '@/shared/payments/package-math';
import { prepaidExpiresAt, prepaidPurchase } from '@/shared/payments/prepaid-package';

function purchaseError(code, message = code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Buying stays off until the student can also book the hours, cancel them and
 * see them in Dinero (F5-B, B4–B7). Only the simulation turns it on; B7 removes this.
 */
export const isPurchaseOpen = () => process.env.PREPAID_PACKAGES_ENABLED === 'true';

/** What the buyer sees of a package just paid. */
function toPurchase(pkg) {
  return {
    id: pkg.id,
    hours: pkg.committedMinutes / MINUTES_PER_HOUR,
    amount: Number(pkg.amount),
    pricePerHour: Number(pkg.pricePerHour),
    discountPercent: Number(pkg.discountPercent),
    paidAt: pkg.paidAt,
    expiresAt: pkg.expiresAt,
    tutor: pkg.tutor,
    course: pkg.course,
  };
}

/**
 * Check that the package can be bought, freeze its price and return the signed
 * Wompi widget parameters. Nothing is created until the charge is approved.
 * @throws PURCHASE_CLOSED | TERMS_NOT_ACCEPTED | SELF_BOOKING | TUTOR_NOT_APPROVED |
 *   COURSE_NOT_FOUND | COURSE_NOT_OFFERED | PACKAGE_TUTOR_DECLINED | NO_PRICE | PACKAGE_INVALID_HOURS
 */
export async function startPurchase({ studentId, tutorId, courseId, hours, acceptTerms, now = new Date() }) {
  if (!isPurchaseOpen()) throw purchaseError('PURCHASE_CLOSED');
  if (acceptTerms !== true) throw purchaseError('TERMS_NOT_ACCEPTED');
  if (studentId === tutorId) throw purchaseError('SELF_BOOKING');

  const [student, tutor, course, offering, schedule] = await Promise.all([
    userRepo.findById(studentId),
    userRepo.findById(tutorId),
    academicRepo.findCourseById(courseId),
    academicRepo.findTutorCourse(tutorId, courseId),
    availabilityRepo.findScheduleByUserId(tutorId),
  ]);
  if (!tutor?.isTutorApproved || !tutor.isActive) throw purchaseError('TUTOR_NOT_APPROVED');
  if (!course) throw purchaseError('COURSE_NOT_FOUND');
  if (offering?.status !== 'Approved') throw purchaseError('COURSE_NOT_OFFERED');
  if (!acceptsPackages(schedule)) throw purchaseError('PACKAGE_TUTOR_DECLINED');

  const purchase = prepaidPurchase({ pricePerHour: pricePerHour(course), hours });
  if (!purchase) throw purchaseError('PACKAGE_INVALID_HOURS');

  const reference = WompiService.generatePackageReference();
  await paymentIntentRepo.create({
    reference,
    kind: 'package',
    metadata: {
      kind: 'package',
      studentId,
      tutorId,
      courseId,
      committedMinutes: purchase.committedMinutes,
      pricePerHour: String(purchase.pricePerHour),
      discountPercent: purchase.discountPercent,
      tutorSharePercent: purchase.tutorSharePercent,
      originalAmount: String(purchase.originalAmount),
      discountAmount: String(purchase.discountAmount),
      termsAcceptedAt: now.toISOString(),
    },
  });

  return {
    ...WompiService.signWidgetIntent({ reference, amount: purchase.amount }),
    purchase: { ...purchase, expiresAt: prepaidExpiresAt(now) },
    customer: {
      email: student?.email ?? null,
      fullName: student?.name ?? '',
      phoneNumber: String(student?.phoneNumber ?? '').replace(/\D/g, '') || '3000000000',
    },
  };
}

/**
 * Create the package an approved charge paid for, on the terms frozen in the
 * intent: a price, tier or tutor preference changed since checkout does not
 * matter, the student already paid. Idempotent on the Wompi transaction.
 * @returns {Promise<{ package: object, alreadyProcessed?: boolean }>}
 * @throws AMOUNT_MISMATCH | INTENT_CONSUMED
 */
export async function fulfilPaidPackage(transaction, stored, now = new Date()) {
  const { id: wompiId, reference, amount_in_cents: paidCents } = transaction;
  const m = stored.metadata;

  const existing = await packageRepo.findByWompiId(wompiId);
  if (existing) return { package: toPurchase(existing), alreadyProcessed: true };
  // One intent buys one package: another charge on it goes to a human.
  if (stored.consumedAt) throw purchaseError('INTENT_CONSUMED', `Payment intent ${reference} was already consumed`);

  const amount = Number(m.originalAmount) - Number(m.discountAmount);
  if (!(Math.abs(Number(paidCents) - amount * 100) <= 1)) {
    throw purchaseError('AMOUNT_MISMATCH', `Package ${reference}: paid=${paidCents} expected=${amount * 100}`);
  }

  let pkg;
  try {
    pkg = await packageRepo.createPrepaid({
      studentId: m.studentId,
      tutorId: m.tutorId,
      courseId: m.courseId,
      createdById: m.studentId,
      committedMinutes: m.committedMinutes,
      discountPercent: m.discountPercent,
      tutorSharePercent: m.tutorSharePercent,
      pricePerHour: m.pricePerHour,
      amount,
      wompiId,
      intentReference: reference,
      paidAt: now,
      termsAcceptedAt: new Date(m.termsAcceptedAt),
      expiresAt: prepaidExpiresAt(now),
    });
  } catch (err) {
    if (err?.code !== 'P2002') throw err;
    // The webhook and confirm-payment confirm the same charge at once: the
    // other one won. If it was a different charge on this intent, nobody booked it.
    const winner = await packageRepo.findByWompiId(wompiId);
    if (!winner) throw purchaseError('INTENT_CONSUMED', `Payment intent ${reference} was already consumed`);
    return { package: toPurchase(winner), alreadyProcessed: true };
  }

  Sentry.addBreadcrumb({ category: 'payments', message: `Prepaid package created: ${pkg.id}`, level: 'info', data: { reference } });
  // waitUntil keeps the writes alive after the response on Vercel.
  waitUntil(notificationService.notifyPackagePurchased({
    packageId: pkg.id,
    student: pkg.student,
    tutor: pkg.tutor,
    course: pkg.course,
    hours: pkg.committedMinutes / MINUTES_PER_HOUR,
  }));
  return { package: toPurchase(pkg) };
}
