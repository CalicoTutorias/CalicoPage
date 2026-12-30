/**
 * Confirmation of a paid session by its tutor. Pure and client-safe.
 *
 *   Pending  → paid, waiting for the tutor.
 *   Accepted → the tutor confirmed: it goes on.
 *   Rejected → the tutor cannot, or their time to answer ran out (`tutorResponse`
 *              'NoResponse'): the student books it again or asks for a refund.
 *
 * Nobody is assigned on their own: the student always chooses.
 */

import { organizerIdOf } from './group-session';
import { needsRefundMethod } from './cancellation';

export const TUTOR_ANSWERS = Object.freeze({ CONFIRM: 'confirm', DECLINE: 'decline' });

/** Characters of the optional reason of a tutor who cannot give the session. */
export const TUTOR_REASON_MAX = 300;

/** The tutor let the time to answer run out. */
export const tutorDidNotAnswer = (session) => session?.status === 'Rejected' && session.tutorResponse === 'NoResponse';

/** Paid, unanswered, and past the tutor's time to answer (the sweep closes it within minutes). */
export const isResponseOverdue = (session, now = new Date()) => (
  session?.status === 'Pending' && Boolean(session.tutorResponseDeadline) && new Date(session.tutorResponseDeadline) <= now
);

/**
 * Whether this student still has to act on a session its tutor declined: they
 * booked it, nobody booked it again and they have not asked for the refund.
 */
export function canRebook(session, userId) {
  if (session?.status !== 'Rejected' || session.rebookedTo || session.refundMethod) return false;
  const organizerId = session.organizerId ?? organizerIdOf(session);
  if (!userId || organizerId !== userId) return false;
  const payments = session.payments ?? [];
  return payments.some((p) => p.status === 'paid') && payments.every((p) => p.refundStatus !== 'Refunded');
}

/** Whether they can ask for the money back instead (nothing to return: a 100 % coupon, package hours). */
export const canAskRefund = (session, userId) => canRebook(session, userId) && needsRefundMethod(session);
