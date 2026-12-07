/**
 * Event Survey Repository
 * Post-event survey responses and the event-side reviews they create, the
 * pending-feedback reads for the home popup, and the reads/writes behind the
 * admin event and survey reminders. Business rules live in
 * event-survey.service.js.
 *
 * Models: EventSurveyResponse, Review (event side of the session/event arc),
 *         EventRegistration (surveyRemindedAt), Event (lastReminderAt)
 */

import prisma from '../prisma';

/**
 * Event reviews are created only here (review.repository.upsertReview
 * refuses calls without a sessionId).
 */
export async function createResponseWithReviews(tx, {
  registrationId, sessionIndex = 0, attended, eventRating, heardFrom = null, heardFromDetail = null, wouldRecommend = null,
  reviews,
}) {
  // Response first: its unique (registrationId, sessionIndex) makes a second
  // (concurrent) submission abort the whole transaction before any review is written.
  const response = await tx.eventSurveyResponse.create({
    data: {
      registrationId,
      sessionIndex,
      attended,
      eventRating: attended ? eventRating : null,
      heardFrom,
      heardFromDetail,
      wouldRecommend,
    },
  });
  if (reviews.length) await tx.review.createMany({ data: reviews });
  return response;
}

/**
 * The user's Confirmed registrations whose first session already started,
 * with the sessions they answered, latest-ending first. Which survey is
 * pending depends on events.sessions (JSON), so the service picks it from
 * this short per-user list (event-sessions.pendingSurveySession).
 */
export async function findSurveyCandidates(userId, now, take = 50) {
  return prisma.eventRegistration.findMany({
    where: {
      userId,
      status: 'Confirmed',
      event: { startsAt: { lt: now }, status: { not: 'Canceled' } },
    },
    orderBy: { event: { endsAt: 'desc' } },
    take,
    select: {
      surveyResponses: { select: { sessionIndex: true } },
      event: {
        select: {
          id: true, slug: true, title: true, endsAt: true, sessions: true,
          tutors: { orderBy: { position: 'asc' }, select: { tutor: { select: { id: true, name: true, profilePictureUrl: true } } } },
          _count: { select: { materials: true } },
        },
      },
    },
  });
}

/** Unrated session reviews of past, live sessions (the TutoringHistory canRate rule), latest first. */
export async function findPendingSessionReview(userId, now) {
  return prisma.review.findMany({
    where: {
      studentId: userId, status: 'pending', rating: null, sessionId: { not: null },
      session: { endTimestamp: { lt: now }, status: { notIn: ['Canceled', 'Rejected'] } },
    },
    orderBy: { session: { endTimestamp: 'desc' } },
    take: 5,
    select: {
      id: true, tutorId: true,
      session: {
        select: {
          id: true, tutorId: true, startTimestamp: true, endTimestamp: true,
          course: { select: { name: true, code: true } },
          tutor: { select: { name: true } },
        },
      },
    },
  });
}

const RECIPIENT_SELECT = { id: true, name: true, email: true };

/** Recipients of the event reminder: every Confirmed registration. */
export async function findConfirmedRegistrants(eventId) {
  return prisma.eventRegistration.findMany({
    where: { eventId, status: 'Confirmed' },
    select: { id: true, user: { select: RECIPIENT_SELECT } },
  });
}

/**
 * Stamp lastReminderAt = now only if it still holds the value the caller
 * read (compare-and-set), so two concurrent clicks cannot both send.
 * @returns {Promise<boolean>} false when another request claimed it first
 */
export async function claimEventReminder(eventId, previousReminderAt, now) {
  const { count } = await prisma.event.updateMany({
    where: { id: eventId, lastReminderAt: previousReminderAt },
    data: { lastReminderAt: now },
  });
  return count === 1;
}

/**
 * Confirmed registrations of the event split in two:
 *   - targets: a survey still missing (fewer than `sessionCount` answered), and
 *     never reminded or reminded before now − cooldownMs;
 *   - excluded: the other Confirmed ones (all answered, or reminded within the cooldown).
 * Rows: { id, surveyRemindedAt, answered, user: { id, name, email } }
 */
export async function findSurveyReminderTargets(eventId, now, cooldownMs, sessionCount = 1) {
  const cutoff = new Date(now.getTime() - cooldownMs);
  const rows = await prisma.eventRegistration.findMany({
    where: { eventId, status: 'Confirmed' },
    select: {
      id: true,
      surveyRemindedAt: true,
      surveyResponses: { select: { sessionIndex: true } },
      user: { select: RECIPIENT_SELECT },
    },
  });
  const targets = [];
  const excluded = [];
  for (const { surveyResponses, ...row } of rows) {
    const answered = new Set(surveyResponses.map((r) => r.sessionIndex)).size >= sessionCount;
    const recentlyReminded = row.surveyRemindedAt !== null && row.surveyRemindedAt >= cutoff;
    (answered || recentlyReminded ? excluded : targets).push({ ...row, answered });
  }
  return { targets, excluded };
}

export async function markSurveyReminded(registrationIds, now) {
  return prisma.eventRegistration.updateMany({
    where: { id: { in: registrationIds } },
    data: { surveyRemindedAt: now },
  });
}
