/**
 * What a cancellation does to the money (plan F7, team decisions 2027-1). Pure
 * and client-safe: the student sees the same figures the server writes.
 *
 *   Student, 1 h or more before the start → 95 % of what they paid goes back;
 *     Calico keeps the other 5 %, which is about what Wompi charged.
 *   Student, less than 1 h before → 45 % goes back, 40 % is the tutor's and
 *     15 % stays with Calico, who pays the Wompi fee out of it.
 *   Tutor (6 h or more before) or Calico → everything goes back.
 *
 * Once the session starts nobody cancels it: whoever did not come is a
 * "No llegó" (no-show.js). Percentages of the student go on what they paid; the
 * tutor's goes on `tutorPayoutBase`, so a coupon Calico absorbs never costs the
 * tutor. The result is written on the payment when the session is canceled.
 *
 * A session booked on a prepaid package (`paidFromPackage`) gives no money back:
 * its hours return to the package (payments/prepaid-package.js), unless the
 * student canceled in the last hour, which spends them and pays the tutor in full.
 */

export const STUDENT_CANCEL_NOTICE_HOURS = 1;
export const TUTOR_CANCEL_NOTICE_HOURS = 6;

/** `sessions.cancellation_rule`; null on what was canceled before this rule. */
export const CANCELLATION_RULES = Object.freeze({ FULL: 'Full', EARLY: 'Early', LATE: 'Late' });

const SPLITS = Object.freeze({
  Full: Object.freeze({ refund: 100, tutor: 0 }),
  Early: Object.freeze({ refund: 95, tutor: 0 }),
  Late: Object.freeze({ refund: 45, tutor: 40 }),
});

const HOUR_MS = 3_600_000;

const hoursLeft = (startTimestamp, now) => (new Date(startTimestamp).getTime() - now.getTime()) / HOUR_MS;

/**
 * The rule a cancellation of the tutor or the student who booked falls under
 * right now, or null when it is too late for them to cancel.
 * @param {{ role: 'tutor'|'student', startTimestamp: Date|string }} args
 */
export function cancellationRuleFor({ role, startTimestamp }, now = new Date()) {
  const left = hoursLeft(startTimestamp, now);
  if (role === 'tutor') return left >= TUTOR_CANCEL_NOTICE_HOURS ? CANCELLATION_RULES.FULL : null;
  if (!(left > 0)) return null;
  return left >= STUDENT_CANCEL_NOTICE_HOURS ? CANCELLATION_RULES.EARLY : CANCELLATION_RULES.LATE;
}

/** Whole percentage of what the student paid that goes back to them. */
export const refundPercentOf = (rule) => SPLITS[rule].refund;

/**
 * Pesos of one payment under `rule`: what goes back to the student and what the
 * tutor gets. The rest is Calico's.
 * @param {string} rule one of CANCELLATION_RULES
 * @param {{ amount: number|string, tutorPayoutBase?: number|string }} payment
 */
export function cancellationSplit(rule, { amount, tutorPayoutBase = amount }) {
  const { refund, tutor } = SPLITS[rule];
  return {
    refund: Math.round((Number(amount) * refund) / 100),
    tutor: Math.round((Number(tutorPayoutBase) * tutor) / 100),
  };
}

/**
 * Whether the hours of a prepaid package paid for the session of this payment.
 * (A manual package has no `paidAt`: each of its sessions is charged on its own.)
 */
export const paidFromPackage = (payment) => payment?.package?.paidAt != null;

/**
 * Whether undoing this session puts hours back in a package instead of giving
 * money back. In a package already closed they could not be used: money, then.
 */
export const returnsHours = (payment) => paidFromPackage(payment) && payment.package.status === 'ACTIVE';

const isCharged = (p) => p.status === 'paid' && Number(p.amount) > 0;
const waitsForRefund = (p) => isCharged(p)
  && (paidFromPackage(p) ? p.refundStatus === 'Pending' : p.refundStatus !== 'Refunded');

/** What the student gets back for the whole session: only what was really charged counts. */
export function sessionRefund(rule, payments = []) {
  return payments.filter((p) => isCharged(p) && !returnsHours(p)).reduce((acc, p) => acc + cancellationSplit(rule, p).refund, 0);
}

/**
 * Whether the student who booked still has to say how they want their money
 * back: the tutor or Calico canceled the session, or the tutor declined it.
 */
export function needsRefundMethod(session) {
  if (!['Canceled', 'Rejected'].includes(session?.status) || session.refundMethod) return false;
  if ((session.participants ?? []).some((p) => p.studentId === session.cancelledBy)) return false;
  return (session.payments ?? []).some(waitsForRefund);
}
