/**
 * "No llegó" (plan F7-A): when a no-show can be reported and what it does to
 * the money. Pure and client-safe: the session page and the API read the same
 * window.
 *
 * The rule (team decisions, 2027-1):
 *   - Whoever came waits 15 minutes, then reports it: the tutor says no student
 *     came (in a group, nobody at all), the student who booked says the tutor
 *     did not. Nothing changes until an admin decides.
 *   - The student did not come: nothing is refunded; tutor and Calico split what
 *     is left after Wompi, computed on the price before a coupon Calico absorbs.
 *   - The tutor did not come: full refund, or the session moves to another time
 *     at no cost. Either way Calico keeps 30 % instead of 20 % of the next
 *     session that tutor gives, and only of that one.
 *   - Booked on a prepaid package: a student who did not come spent the hour and
 *     the tutor is paid in full; when the tutor did not come the hour returns to
 *     the package, which refunds no money and so has no 30 %.
 */

import { tutorPayoutAmount, wompiFee } from '../payments/fees';
import { paidFromPackage } from './cancellation';

export const NO_SHOW_WAIT_MINUTES = 15;
export const NO_SHOW_REPORT_HOURS = 48;
export const NO_SHOW_NOTE_MAX = 500;
/** Calico's commission on the next session of a tutor who did not show up. */
export const NO_SHOW_COMMISSION_RATE = 0.30;
export const NO_SHOW_COMMISSION_PCT = `${Math.round(NO_SHOW_COMMISSION_RATE * 100)}%`;

export const NO_SHOW_PARTIES = Object.freeze({ TUTOR: 'Tutor', STUDENT: 'Student' });

/** What an admin can decide about a report. */
export const NO_SHOW_OUTCOMES = Object.freeze(['studentAbsent', 'tutorRefund', 'tutorReschedule', 'dismiss']);

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** [from, to] in which a no-show of this session can be reported. */
export function noShowWindow({ startTimestamp, endTimestamp }) {
  return {
    from: new Date(new Date(startTimestamp).getTime() + NO_SHOW_WAIT_MINUTES * MINUTE_MS),
    to: new Date(new Date(endTimestamp).getTime() + NO_SHOW_REPORT_HOURS * HOUR_MS),
  };
}

/** @returns {'early'|'open'|'closed'} */
export function noShowWindowState(session, now = new Date()) {
  const { from, to } = noShowWindow(session);
  if (now < from) return 'early';
  return now <= to ? 'open' : 'closed';
}

/**
 * True when an admin confirmed that no student came to this session: it stays
 * `Completed`, but nobody rates anybody. `noShows` are the session's rows.
 */
export function studentDidNotShow(session) {
  return Boolean(session?.noShows?.some((n) => n.status === 'Confirmed' && n.absentParty === NO_SHOW_PARTIES.STUDENT));
}

const cents = (n) => Math.round(n * 100) / 100;

/**
 * The tutor's half when the student did not come: (base − Wompi fee) / 2. The
 * base is `tutorPayoutBase`: the list price when Calico absorbs the coupon,
 * the charged amount when the discount is shared. Never below zero.
 */
export function studentNoShowTutorAmount({ amount, tutorPayoutBase, viaWompi }) {
  const fee = viaWompi ? wompiFee(amount) : 0;
  return cents(Math.max(0, (Number(tutorPayoutBase) - fee) / 2));
}

/** What a payment owes the tutor when no student came to its session. */
export function studentAbsentTutorAmount(payment) {
  if (paidFromPackage(payment)) return Number(payment.tutorPayoutAmount);
  return studentNoShowTutorAmount({
    amount: payment.amount, tutorPayoutBase: payment.tutorPayoutBase, viaWompi: Boolean(payment.wompiId),
  });
}

/** What the tutor gets for the session that carries the penalty (70 % of the base). */
export function penalizedTutorAmount({ tutorPayoutBase, groupSurcharge = 0 }) {
  return tutorPayoutAmount(tutorPayoutBase, { groupSurcharge, commissionRate: NO_SHOW_COMMISSION_RATE });
}
