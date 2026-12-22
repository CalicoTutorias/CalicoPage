/**
 * Booking on the hours of a prepaid package (plan F5-B, B4): nothing is charged,
 * the session takes its minutes from the balance and gets its own payment row
 * (`package_id`, no `wompi_id`), which is what the tutor is paid from.
 *
 * The slot follows the rules of any other booking. The session and its payment
 * are written in one transaction that holds the package, so two bookings at once
 * cannot spend the same hour. Money rules: src/shared/payments/prepaid-package.js.
 */

import * as Sentry from '@sentry/nextjs';
import * as availabilityRepo from '../repositories/availability.repository';
import * as packageRepo from '../repositories/session-package.repository';
import * as paymentRepo from '../repositories/payment.repository';
import * as sessionService from './session.service';
import { invalidateAllMetrics } from './admin-metrics.service';
import { isPrepaid, prepaidBalance, prepaidDurations, prepaidSessionPricing } from '@/shared/payments/prepaid-package';
import { maxSessionMinutesOf, minutesBetween } from '@/shared/sessions/session-duration';

const MAX_ATTEMPTS = 4;

function bookingError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

/** Whether this student can book `start` on the package. The balance is checked under the lock. */
function assertUsable(pkg, { studentId, start }) {
  // Someone else's package answers like one that does not exist.
  if (!pkg || !isPrepaid(pkg) || pkg.student.id !== studentId) throw bookingError('PACKAGE_NOT_FOUND');
  if (pkg.status !== 'ACTIVE') throw bookingError('PACKAGE_CLOSED');
  if (start >= pkg.expiresAt) throw bookingError('PACKAGE_EXPIRED');
}

/** Take `minutes` from the locked package and write the payment of the session. */
async function takeHours(tx, { packageId, studentId, sessionId, start, minutes, maxMinutes }) {
  const pkg = await packageRepo.lockForBooking(tx, packageId);
  assertUsable(pkg, { studentId, start });

  const { remainingMinutes } = prepaidBalance(pkg, pkg.payments);
  if (minutes > remainingMinutes) throw bookingError('PACKAGE_HOURS_EXCEEDED');
  // 1 h out of 1 h 30 would leave 30 minutes nobody can book.
  if (!prepaidDurations(remainingMinutes, maxMinutes).includes(minutes)) throw bookingError('PACKAGE_DURATION_NOT_ALLOWED');

  const { amount, originalAmount, discountAmount, tutorPayoutBase } = prepaidSessionPricing(pkg, pkg.payments, minutes);
  return paymentRepo.create({
    sessionId, studentId, tutorId: pkg.tutor.id, packageId, amount, originalAmount, discountAmount, tutorPayoutBase, status: 'paid',
  }, tx);
}

/**
 * @returns {Promise<{ session: object, payment: object, package: { id, remainingMinutes } }>}
 * @throws PACKAGE_NOT_FOUND | PACKAGE_CLOSED | PACKAGE_EXPIRED | PACKAGE_HOURS_EXCEEDED |
 *   PACKAGE_DURATION_NOT_ALLOWED, or any BOOKING_REFUSAL_CODES of the slot
 */
export async function bookWithPackage({ packageId, studentId, startTimestamp, endTimestamp, topicsToReview, attachments = [] }) {
  const pkg = await packageRepo.findById(packageId);
  const start = new Date(startTimestamp);
  const end = new Date(endTimestamp);
  assertUsable(pkg, { studentId, start });

  const slot = { tutorId: pkg.tutor.id, courseId: pkg.course.id, startTimestamp: start, endTimestamp: end };
  await sessionService.assertSlotBookable(studentId, slot);
  const maxMinutes = maxSessionMinutesOf(await availabilityRepo.findScheduleByUserId(pkg.tutor.id));

  let payment;
  const book = () => sessionService.bookPaidSession(
    { studentId, ...slot, notes: `Booked with package ${packageId}`, topicsToReview, attachments },
    {
      relaxSlotPolicy: false, // nothing was charged for this slot: a refusal strands no money
      withinTransaction: async (tx, sessionId) => {
        payment = await takeHours(tx, {
          packageId, studentId, sessionId, start, minutes: minutesBetween(start, end), maxMinutes,
        });
      },
    },
  );

  // P2034: another booking of this package or this tutor committed first. Nothing
  // was written, so try again on the new balance and calendar.
  let session;
  for (let attempt = 1; !session; attempt += 1) {
    try {
      session = await book();
    } catch (err) {
      if (err?.code !== 'P2034' || attempt === MAX_ATTEMPTS) throw err;
    }
  }

  // Best effort, as in session-checkout.service: the booking is already written.
  try {
    await paymentRepo.incrementTutorNextPayment(pkg.tutor.id, payment.tutorPayoutBase);
  } catch (err) {
    console.error('[package-booking] Failed to update tutor next_payment:', err.message);
    Sentry.captureException(err, { level: 'warning', tags: { domain: 'payments', operation: 'increment-tutor-next-payment' } });
  }
  invalidateAllMetrics();

  const after = await packageRepo.findById(packageId);
  return {
    session,
    payment: { id: payment.id, amount: Number(payment.amount) },
    package: { id: packageId, remainingMinutes: prepaidBalance(after, after.payments).remainingMinutes },
  };
}
