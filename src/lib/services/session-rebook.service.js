/**
 * Booking again a session its tutor declined, or did not answer in time.
 *
 * The student who booked chooses another time or another tutor and pays nothing:
 * the payment moves, as it is, to a new session of the same course, length and
 * group. So it can go to the same tutor or to one who charges the same per hour;
 * at another price it is a new booking, and the first payment is refunded. Hours
 * of a prepaid package are tied to its tutor and already went back to it: that
 * session is booked again from the package.
 *
 * The declined session stays as history and points to the one that replaced it.
 * The new one starts over: its tutor has to confirm it.
 */

import * as sessionRepo from '../repositories/session.repository';
import * as availabilityRepo from '../repositories/availability.repository';
import * as paymentRepo from '../repositories/payment.repository';
import * as sessionService from './session.service';
import * as notificationService from './notification.service';
import { getCourseAvailability } from './course-availability.service';
import { invalidateAllMetrics } from './admin-metrics.service';
import { BOOKING_REFUSAL_CODES } from '../payments/booking-refusals';
import { computeSessionAmount } from '@/shared/payments/session-amount';
import { paidFromPackage, sessionRefund } from '@/shared/sessions/cancellation';
import { groupSurcharge, maxGroupSizeOf, organizerIdOf } from '@/shared/sessions/group-session';
import { minutesBetween } from '@/shared/sessions/session-duration';
import { bookingNoticeMinutesOf } from '@/shared/config/availability';
import { canAskRefund, canRebook, tutorDidNotAnswer } from '@/shared/sessions/tutor-confirmation';
import { MS_PER_MINUTE, shownLimit } from '../sessions/response-window';

/** Tutors suggested for the time the student had chosen. */
export const MAX_SAME_TIME_TUTORS = 5;
/** The same, when the tutor did not answer. */
export const MAX_TIMEOUT_TUTORS = 3;

const ERRORS = Object.freeze({
  NOT_FOUND: [404, 'No encontramos esta tutoría'],
  FORBIDDEN: [403, 'Solo quien agendó la tutoría puede reagendarla'],
  REBOOK_NOT_AVAILABLE: [409, 'Esta tutoría ya no se puede reagendar'],
  TUTOR_NOT_ELIGIBLE: [409, 'Este tutor no puede dar esta tutoría con el pago que ya hiciste'],
  NOTICE_TOO_SHORT: [409, 'Ya pasó el tiempo para tomar esa hora'],
  INVALID_REQUEST: [400, 'Faltan datos para reagendar la tutoría'],
});

const fail = (code, extra = {}) => Object.assign(new Error(ERRORS[code][1]), { code, ...extra });

/** @returns {{ status: number, message: string }|null} null when `err` is not one of ours. */
export function rebookErrorOf(err) {
  const known = ERRORS[err?.code];
  if (known) return { status: known[0], message: known[1] };
  return BOOKING_REFUSAL_CODES.includes(err?.code) ? { status: 409, message: err.message } : null;
}

const HOUR_MINUTES = 60;

/** What the session costs without the group's surcharge, by the price it was paid at. */
function paidBase(session) {
  const payment = session.payments?.find((p) => p.status === 'paid');
  if (!payment || paidFromPackage(payment)) return null;
  return Number(payment.originalAmount) - Number(payment.groupSurcharge ?? 0);
}

function baseAmount(session, pricePerHour) {
  if (!(pricePerHour > 0)) return null;
  return computeSessionAmount({
    course: { basePrice: pricePerHour }, startTimestamp: session.startTimestamp, endTimestamp: session.endTimestamp,
  });
}

const membersOf = (session) => new Set((session.participants ?? []).map((p) => p.studentId));

/**
 * The payment covers this tutor: the one who was paid for (even if their price
 * changed since) or another at the same price.
 */
const isCovered = (session, tutor) => {
  const base = paidBase(session);
  return base != null && (tutor.id === session.tutorId || baseAmount(session, tutor.pricePerHour) === base);
};

/** The last moment at which a tutor with this schedule can be booked for `startTimestamp`. */
const closesAt = (startTimestamp, schedule) => (
  new Date(new Date(startTimestamp).getTime() - bookingNoticeMinutesOf(schedule) * MS_PER_MINUTE)
);

async function schedulesOf(tutorIds) {
  const schedules = await availabilityRepo.findSchedulesByUserIds(tutorIds);
  return new Map(schedules.map((schedule) => [schedule.userId, schedule]));
}

/**
 * Other tutors free at the very time of a session its tutor will not give, those
 * the payment covers first and then by rating: always the same for the same
 * data. Whoever already refused that time is out.
 *
 * If the tutor did not answer, only those who can still be booked with their
 * minimum notice; `closesAt` is until when each one can.
 *
 * @param {object} session as in session.repository → findById
 * @returns {Promise<Array<{ id: string, name: string, samePayment: boolean, amount: number, rating: number, reviewCount: number, closesAt: Date }>>}
 *   `amount`: the whole session with them, at their price.
 */
export async function findSameTimeTutors(session, now = new Date()) {
  if (new Date(session.startTimestamp) <= now) return [];
  const timedOut = tutorDidNotAnswer(session);
  const limit = timedOut ? MAX_TIMEOUT_TUTORS : MAX_SAME_TIME_TUTORS;
  const members = membersOf(session);
  const organizerId = organizerIdOf(session);
  const [{ tutors }, refused] = await Promise.all([
    getCourseAvailability(session.courseId, { viewerId: organizerId, now }),
    sessionRepo.findRefusedTutorIds(session),
  ]);
  const others = tutors.filter((tutor) => !refused.has(tutor.id) && !members.has(tutor.id) && tutor.pricePerHour > 0);
  const schedules = await schedulesOf(others.map((tutor) => tutor.id));
  const hours = minutesBetween(session.startTimestamp, session.endTimestamp) / HOUR_MINUTES;
  const candidates = others
    .map(({ id, name, pricePerHour, rating, reviewCount }) => ({
      id,
      name,
      rating,
      reviewCount,
      samePayment: isCovered(session, { id, pricePerHour }),
      amount: baseAmount(session, pricePerHour) + groupSurcharge({ groupSize: session.maxCapacity, hours, pricePerHour }),
      closesAt: closesAt(session.startTimestamp, schedules.get(id)),
    }))
    .filter((tutor) => !timedOut || tutor.closesAt > now)
    .sort((a, b) => Number(b.samePayment) - Number(a.samePayment)); // stable: keeps the order by rating

  const free = [];
  for (const tutor of candidates) {
    if (free.length === limit) break;
    const bookable = await sessionService.isSlotBookable(organizerId, {
      tutorId: tutor.id,
      courseId: session.courseId,
      startTimestamp: session.startTimestamp,
      endTimestamp: session.endTimestamp,
      groupSize: session.maxCapacity,
    });
    if (bookable) free.push(tutor);
  }
  return free;
}

/** findSameTimeTutors, best effort: with an error the student just gets no suggestion. */
export async function tutorsAtSameTime(session, now = new Date()) {
  try {
    return await findSameTimeTutors(session, now);
  } catch (err) {
    console.error('[session-rebook] Could not look for other tutors', { sessionId: session.id, err: err?.message });
    return [];
  }
}

/** Until when these alternatives stand: the first of them to close, never the last. Null without any. */
export const firstToClose = (tutors) => (
  tutors.length > 0 ? new Date(Math.min(...tutors.map((tutor) => tutor.closesAt.getTime()))) : null
);

/** What an alternative costs the student, as the emails say it. */
const COP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const alternativeFacts = ({ name, samePayment, amount }) => ({
  name, detail: samePayment ? 'Mismo precio: no pagas de nuevo' : `${COP.format(amount)} por la tutoría, se paga aparte`,
});

async function loadToRebook(sessionId, userId) {
  const session = await sessionRepo.findById(sessionId);
  if (!session || !membersOf(session).has(userId)) throw fail('NOT_FOUND');
  if (organizerIdOf(session) !== userId) throw fail('FORBIDDEN');
  if (!canRebook(session, userId)) throw fail('REBOOK_NOT_AVAILABLE', { rebookedToId: session.rebookedTo?.id ?? null });
  return session;
}

/** Tutors and hours the payment covers, in the shape of GET /api/courses/[id]/availability. */
async function coveredAvailability(session, now) {
  const minutes = minutesBetween(session.startTimestamp, session.endTimestamp);
  const members = membersOf(session);
  const [{ tutors: all, slots: allSlots }, refused] = await Promise.all([
    getCourseAvailability(session.courseId, { viewerId: organizerIdOf(session), now }),
    sessionRepo.findRefusedTutorIds(session),
  ]);
  const covered = all.filter((tutor) => !members.has(tutor.id) && isCovered(session, tutor));
  const schedules = await schedulesOf(covered.map((tutor) => tutor.id));
  const tutors = covered.filter((tutor) => maxGroupSizeOf(schedules.get(tutor.id)) >= session.maxCapacity);
  const ids = new Set(tutors.map((tutor) => tutor.id));
  const refusedStart = new Date(session.startTimestamp).getTime();

  const slots = allSlots
    .map(({ startTimestamp, options }) => ({
      startTimestamp,
      options: options
        .filter(({ tutorId, durations }) => ids.has(tutorId) && durations.includes(minutes)
          // They already said no to that very hour, or did not answer.
          && !(refused.has(tutorId) && Date.parse(startTimestamp) === refusedStart))
        .map(({ tutorId }) => ({ tutorId, durations: [minutes] })),
    }))
    .filter(({ options }) => options.length > 0);
  return { tutors, slots };
}

/**
 * Everything the "Reagendar tutoría" page needs.
 * @returns {Promise<{ mode: 'move'|'package', session: object, minutes: number, refund: { available: boolean, amount: number },
 *   sameTime: Array, sameTimeUntil: Date|null, tutors: Array, slots: Array }>}  `package`: it is booked again from the package, so no hours here.
 */
export async function getOptions({ sessionId, userId, now = new Date() }) {
  const session = await loadToRebook(sessionId, userId);
  const fromPackage = session.payments.some(paidFromPackage);
  const [sameTime, availability] = await Promise.all([
    tutorsAtSameTime(session, now),
    fromPackage ? { tutors: [], slots: [] } : coveredAvailability(session, now),
  ]);
  const noResponse = tutorDidNotAnswer(session);
  const limit = noResponse ? firstToClose(sameTime) : null;
  return {
    mode: fromPackage ? 'package' : 'move',
    session: {
      id: session.id,
      course: { id: session.course?.id, name: session.course?.name, code: session.course?.code },
      tutor: { id: session.tutor?.id, name: session.tutor?.name },
      startTimestamp: session.startTimestamp,
      endTimestamp: session.endTimestamp,
      sessionType: session.sessionType,
      maxCapacity: session.maxCapacity,
      reason: session.tutorResponseReason ?? null,
      noResponse,
    },
    minutes: minutesBetween(session.startTimestamp, session.endTimestamp),
    refund: { available: canAskRefund(session, userId), amount: sessionRefund('Full', session.payments) },
    sameTime,
    // Past the limit shown (it closes at night) and still possible: no limit is told.
    sameTimeUntil: limit && shownLimit(limit) > now ? shownLimit(limit) : null,
    ...availability,
  };
}

/**
 * Books the session again, with the payment it already has.
 * @returns {Promise<{ session: object }>} the new one, waiting for its tutor.
 * @throws an ERRORS code, or any of BOOKING_REFUSAL_CODES when the slot is not bookable
 */
export async function rebook({ sessionId, userId, tutorId, startTimestamp, now = new Date() }) {
  const start = new Date(startTimestamp);
  if (!tutorId || Number.isNaN(start.getTime())) throw fail('INVALID_REQUEST');
  const session = await loadToRebook(sessionId, userId);
  if (session.payments.some(paidFromPackage)) throw fail('REBOOK_NOT_AVAILABLE');

  const sameTutor = tutorId === session.tutorId;
  const sameTime = start.getTime() === new Date(session.startTimestamp).getTime();
  const tutor = sameTutor
    ? { id: tutorId }
    : (await getCourseAvailability(session.courseId, { viewerId: userId })).tutors.find((t) => t.id === tutorId);
  if (!tutor || membersOf(session).has(tutorId) || !isCovered(session, tutor)
    || (sameTime && (await sessionRepo.findRefusedTutorIds(session)).has(tutorId))) {
    throw fail('TUTOR_NOT_ELIGIBLE');
  }
  if (tutorDidNotAnswer(session) && closesAt(start, (await schedulesOf([tutorId])).get(tutorId)) <= now) throw fail('NOTICE_TOO_SHORT');

  const minutes = minutesBetween(session.startTimestamp, session.endTimestamp);
  const slot = {
    tutorId, courseId: session.courseId, startTimestamp: start, endTimestamp: new Date(start.getTime() + minutes * 60_000),
  };
  await sessionService.assertSlotBookable(userId, { ...slot, groupSize: session.maxCapacity });

  let created;
  try {
    created = await sessionService.bookPaidSession(
      {
        studentId: userId,
        ...slot,
        sessionType: session.sessionType,
        maxCapacity: session.maxCapacity,
        locationType: session.locationType,
        notes: session.notes,
        topicsToReview: session.topicsToReview,
      },
      {
        relaxSlotPolicy: false, // the student is still here to choose another hour
        rebookedFromId: session.id,
        withinTransaction: (tx, newId) => sessionRepo.moveBookingToSession(tx, {
          fromSessionId: session.id, toSessionId: newId, toTutorId: tutorId, organizerId: userId,
        }),
      },
    );
  } catch (err) {
    // Two presses at once: the unique `rebooked_from_id` or the lock lets only one through.
    if (err?.code === 'P2002' || err?.code === 'P2034') throw fail('REBOOK_NOT_AVAILABLE');
    throw err;
  }

  if (!sameTutor) {
    try {
      const paid = await paymentRepo.findBySessionId(created.id);
      if (paid) await paymentRepo.incrementTutorNextPayment(tutorId, paid.tutorPayoutBase);
    } catch (err) {
      console.error('[session-rebook] Failed to update tutor next_payment', { sessionId: created.id, err: err?.message });
    }
  }
  invalidateAllMetrics();
  await notificationService.notifySessionRebooked(created, userId);
  return { session: sessionService.scopeSessionForStudent(created, userId) };
}
