/**
 * Session Service
 * Business logic for tutoring session lifecycle:
 *   create → accept/reject → complete/cancel
 *
 * Integrates with Google Calendar via calico-calendar.service.js
 * for accepted/cancelled sessions.
 */

import * as Sentry from '@sentry/nextjs';
import { waitUntil } from '@vercel/functions';
import * as sessionRepo from '../repositories/session.repository';
import { studentDidNotShow } from '@/shared/sessions/no-show';
import * as availabilityRepo from '../repositories/availability.repository';
import * as userRepo from '../repositories/user.repository';
import * as reviewRepo from '../repositories/review.repository';
import * as studentReviewRepo from '../repositories/student-review.repository';
import * as tutorProfileRepo from '../repositories/tutor-profile.repository';
import * as paymentRepo from '../repositories/payment.repository';
import * as academicRepo from '../repositories/academic.repository';
import * as notificationService from './notification.service';
import * as calicoCalendar from './calico-calendar.service';
import * as emailService from './email.service';
import * as sessionAttachmentService from './session-attachment.service';
import { blockAppliesToDate, selectBookableBlocks } from '@/shared/availability/bookable-blocks';
import {
  GROUP_MAX_SIZE, isAllowedGroupSize, isGroupSession, maxGroupSizeOf, normalizeGroupSize, organizerIdOf,
} from '@/shared/sessions/group-session';
import { zonedWallTimeToTimestamp } from '../availability/zoned-time';
import {
  SESSION_DURATIONS, isAllowedDuration, maxHoursPerDayOf, maxSessionMinutesOf, minutesBetween,
} from '@/shared/sessions/session-duration';

/** en-US short weekday → JS getDay() (0 Sun … 6 Sat), aligned with Availability.dayOfWeek */
const WEEKDAY_SHORT_EN_TO_NUM = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Wall-clock in IANA timezone (same meaning as weekly availability: dayOfWeek + TIME in that zone).
 */
function getWallClockInTimeZone(date, timeZone) {
  const tz = timeZone || 'America/Bogota';
  const tryFormat = (z) => {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: z,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(date);
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const dayOfWeek = WEEKDAY_SHORT_EN_TO_NUM[map.weekday];
    if (dayOfWeek === undefined) {
      throw new Error(`Unexpected weekday: ${map.weekday}`);
    }
    return {
      dayOfWeek,
      // Local calendar date, needed to match one-time (specificDate) blocks.
      isoDate: `${map.year}-${map.month}-${map.day}`,
      hour: parseInt(map.hour, 10) % 24, // some ICU builds print midnight as "24"
      minute: parseInt(map.minute, 10),
      second: parseInt(map.second || '0', 10),
    };
  };
  try {
    return tryFormat(tz);
  } catch {
    return tryFormat('America/Bogota');
  }
}

/** Match Prisma @db.Time (epoch date) for numeric compare */
function wallClockToEpochDate({ hour, minute, second }) {
  return new Date(Date.UTC(1970, 0, 1, hour, minute, second || 0));
}

/** Prisma Date or API string HH:mm:ss → comparable epoch Date */
function availabilityTimeToComparableDate(value) {
  if (value == null) return null;
  if (typeof value === 'string') {
    const m = value.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) {
      return new Date(
        Date.UTC(1970, 0, 1, parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3] || '0', 10)),
      );
    }
  }
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ===== QUERIES =====

export async function getSessionById(id) {
  const session = await sessionRepo.findById(id);
  if (!session) {
    const err = new Error('Session not found');
    err.code = 'NOT_FOUND';
    throw err;
  }
  return session;
}

export async function getSessionsByTutor(tutorId, limit = 50) {
  const sessions = await sessionRepo.findByTutor(tutorId, limit);
  return enrichSessionsForTutor(sessions, tutorId);
}

/**
 * Attach tutor-only data to session payloads (PRIVATE — never call for
 * student-facing responses).
 *
 * By business rule the tutor sees ONLY the student's star score, never the
 * comments and never the number of ratings:
 *  - `studentRating`: the aggregate average as a `number`, or `null` when the
 *    student has no ratings yet (so the UI can show "Nuevo" WITHOUT leaking the
 *    count). `studentRatingCount` is deliberately NOT exposed to tutors.
 *  - `studentReviewStatus`: content-free `[{ studentId, status }]` — which
 *    students this tutor still has pending to rate. NO rating, NO comment. The
 *    review text is admin-only; the tutor cannot read back even what they wrote.
 * Two batch queries total, regardless of list size.
 */
export async function enrichSessionsForTutor(sessions, tutorId) {
  if (!sessions || sessions.length === 0) return sessions;

  const studentIds = [
    ...new Set(
      sessions.flatMap((s) => (s.participants || []).map((p) => p.studentId)),
    ),
  ];
  const sessionIds = sessions.map((s) => s.id);

  const [ratingsMap, statusBySession] = await Promise.all([
    studentReviewRepo.getStudentRatingsMap(studentIds),
    studentReviewRepo.findStatusBySessionIdsForTutor(sessionIds, tutorId),
  ]);

  return sessions.map((session) => ({
    ...session,
    participants: (session.participants || []).map((p) => {
      const rating = ratingsMap.get(p.studentId);
      return {
        ...p,
        student: {
          ...p.student,
          // average only; null = no ratings yet ("Nuevo"). Count never travels.
          studentRating: rating && rating.count > 0 ? rating.average : null,
        },
      };
    }),
    studentReviewStatus: statusBySession.get(session.id) || [],
  }));
}

/** Single-session variant — used by GET /api/sessions/:id when the caller is the tutor. */
export async function enrichSessionForTutor(session, tutorId) {
  const [enriched] = await enrichSessionsForTutor([session], tutorId);
  return enriched;
}

/**
 * What one student may see of a session they are in. Individual sessions go
 * through untouched. In a group session:
 *  - `isOrganizer` / `organizerId` say who booked it (the only student who
 *    can cancel it and manage its invitations);
 *  - the other students keep name and photo only — never their email;
 *  - what was charged is the organiser's business: guests get no payments;
 *  - reviews are each student's own.
 * Apply to EVERY student-facing session payload.
 */
export function scopeSessionForStudent(session, studentId) {
  if (!session || !isGroupSession(session)) return session;
  const organizerId = organizerIdOf(session);
  const isOrganizer = organizerId === studentId;
  return {
    ...session,
    organizerId,
    isOrganizer,
    participants: (session.participants || []).map((p) => {
      if (p.studentId === studentId) return p;
      const { id, name, profilePictureUrl, verifiedUniversity } = p.student || {};
      return { ...p, student: { id, name, profilePictureUrl, verifiedUniversity } };
    }),
    payments: isOrganizer ? session.payments : [],
    ...(session.reviews ? { reviews: session.reviews.filter((r) => r.studentId === studentId) } : {}),
  };
}

export async function getSessionsByStudent(studentId, limit = 50) {
  const sessions = await sessionRepo.findByStudent(studentId, limit);
  return sessions.map((session) => scopeSessionForStudent(session, studentId));
}

/** A no-show under review, or confirmed against the student: there is nothing to rate. */
const nobodyRates = (session) => (
  Boolean(session.noShows?.some((n) => n.status === 'Reported')) || studentDidNotShow(session)
);

export async function getStudentHistory(studentId, limit = 50) {
  // Get all sessions where student participated
  const sessions = await sessionRepo.findByStudent(studentId, limit);
  
  // Ensure pending reviews exist for past sessions
  const now = new Date();
  let reviewsCreated = 0;
  for (const session of sessions) {
    const isPast = session.endTimestamp < now;
    
    // Only create pending reviews for sessions that actually ran (not canceled/rejected)
    const isEligible = isPast &&
      session.status !== 'Canceled' &&
      session.status !== 'Rejected' &&
      !nobodyRates(session);

    if (isEligible) {
      // Only create a placeholder when NO review row exists yet for this
      // (session, student, tutor). Previously we also re-created when the
      // existing row was not "pending + null rating", which silently
      // downgraded a just-submitted `done` review back to `pending` via
      // upsertReview's update path.
      const existingReview = session.reviews?.find(
        (r) => r.studentId === studentId && r.tutorId === session.tutorId
      );

      if (!existingReview) {
        try {
          const created = await reviewRepo.upsertReview({
            sessionId: session.id,
            studentId: studentId,
            tutorId: session.tutorId,
            // Persist the denormalized course on the placeholder so the per-
            // subject rating breakdown works the moment the student rates it.
            courseId: session.courseId,
            rating: null,
            status: 'pending',
            comment: null,
          });
          reviewsCreated++;
          console.log(`✓ Pending review created for session ${session.id}: review.id=${created.id}, status=${created.status}`);
        } catch (err) {
          // Log error but continue
          console.error(`✗ Failed to create pending review for session ${session.id}:`, err.message);
        }
      }
    }
  }
  
  if (reviewsCreated > 0) {
    console.log(` Created ${reviewsCreated} pending reviews for past sessions`);
  }
  
  // Re-fetch only when placeholders were actually inserted; otherwise the
  // first read is already the final picture and a second round-trip is waste.
  const sessionsWithReviews = reviewsCreated > 0
    ? await sessionRepo.findByStudent(studentId, limit)
    : sessions;
  
  // Enrich with review info
  const enriched = await Promise.all(
    sessionsWithReviews.map(async (session) => {
      // Find pending review: one where student is reviewer and tutor is reviewee, rating is null
      const pendingReview = (!nobodyRates(session) && session.reviews?.find(
        (r) => r.studentId === studentId && r.tutorId === session.tutorId && r.rating === null
      )) || null;

      return {
        ...scopeSessionForStudent(session, studentId),
        pendingReview,
        // Only how many: the files themselves stay behind the review (session-material.service).
        materialsCount: session._count?.materials ?? 0,
      };
    })
  );

  return enriched;
}

export async function getSessionsByTutorAndStatus(tutorId, status, limit = 50) {
  const sessions = await sessionRepo.findByTutorAndStatus(tutorId, status, limit);
  return enrichSessionsForTutor(sessions, tutorId);
}

export async function getStudentStats(userId) {
  const [sessionStats, ratingStats] = await Promise.all([
    sessionRepo.getStudentStats(userId),
    reviewRepo.getAverageScore(userId),
  ]);
  return {
    sessionsThisWeek: sessionStats.sessionsThisWeek,
    totalCompleted: sessionStats.totalCompleted,
    activeCoursesCount: sessionStats.activeCoursesCount,
    averageRating: ratingStats.count > 0 ? Math.round(ratingStats.average * 10) / 10 : null,
  };
}

// ===== CREATE SESSION (Student books a tutor) =====

const ALLOWED_SLOT_MINUTES = new Set([0, 10, 20, 30, 40, 45, 50]);

function bookingError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Every check a booking must pass, without creating anything.
 *
 * Hard rules always throw: self-booking, tutor not approved, malformed times.
 * Slot-policy rules (allowed length — 1 h, 1 h 30 or 2 h, up to the tutor's
 * cap —, allowed start minute, inside availability, max HOURS per day, tutor
 * offering the course — see SLOT_POLICY_CODES) throw by default; with
 * `relaxSlotPolicy` they are collected in `violations` instead. Only the
 * post-payment path relaxes them: the money is already charged and the slot
 * was validated before charging (create-intent → assertSlotBookable).
 *
 * The overlap check is NOT here — it runs inside the create transaction
 * (`createSessionWithParticipant`) or in `assertSlotBookable`.
 */
async function validateBookingRequest(studentId, { tutorId, courseId, startTimestamp, endTimestamp, groupSize = 1 }, { relaxSlotPolicy = false } = {}) {
  const violations = [];
  const policy = (code, message) => {
    if (!relaxSlotPolicy) throw bookingError(code, message);
    violations.push({ code, message });
  };

  // 1. Cannot book yourself
  if (studentId === tutorId) {
    throw bookingError('SELF_BOOKING', 'No puedes reservar una sesión contigo mismo');
  }

  // 2. Verify the tutor is approved
  const tutor = await userRepo.findById(tutorId);
  if (!tutor || !tutor.isTutorApproved) {
    throw bookingError('TUTOR_NOT_APPROVED', 'El tutor no existe o no está aprobado');
  }

  // The course must be one the tutor offers today: the search hides the rest,
  // but a page left open or a direct link still lands here.
  const tutorCourse = await academicRepo.findTutorCourse(tutorId, courseId);
  if (tutorCourse?.status !== 'Approved') {
    policy('COURSE_NOT_OFFERED', 'El tutor no ofrece esta materia en este momento');
  }

  const start = new Date(startTimestamp);
  const end = new Date(endTimestamp);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
    throw bookingError('INVALID_TIMES', 'startTimestamp must be before endTimestamp');
  }

  // Schedule first: timezone defines how weekly TIME + dayOfWeek match the session instant
  const schedule = await availabilityRepo.findScheduleByUserId(tutorId);
  const tutorTimeZone = schedule?.timezone || 'America/Bogota';

  // Slot business rule: 1 h, 1 h 30 or 2 h, up to what this tutor accepts.
  const durationMinutes = minutesBetween(start, end);
  const maxSessionMinutes = maxSessionMinutesOf(schedule);
  if (!isAllowedDuration(durationMinutes, maxSessionMinutes)) {
    const allowed = SESSION_DURATIONS.filter((m) => m <= maxSessionMinutes).map((m) => `${m / 60} h`).join(', ');
    policy('INVALID_DURATION', `La sesión debe durar ${allowed}`);
  }

  // Group size: up to what this tutor accepts (1 = individual only).
  const maxGroupSize = maxGroupSizeOf(schedule);
  if (!isAllowedGroupSize(normalizeGroupSize(groupSize), maxGroupSize)) {
    policy('GROUP_SIZE_NOT_ALLOWED', `El tutor acepta máximo ${maxGroupSize} ${maxGroupSize === 1 ? 'persona' : 'personas'} por tutoría`);
  }

  // 3. Check availability — same calendar day & wall-clock in tutor TZ as stored blocks (not UTC)
  const localStart = getWallClockInTimeZone(start, tutorTimeZone);
  const localEnd = getWallClockInTimeZone(end, tutorTimeZone);

  if (localStart.dayOfWeek !== localEnd.dayOfWeek) {
    policy('INVALID_TIMES', 'La sesión debe comenzar y terminar el mismo día (zona horaria del tutor)');
  }

  // Slot business rule: start minute must be one of the allowed marks (in tutor TZ).
  if (!ALLOWED_SLOT_MINUTES.has(localStart.minute)) {
    policy('INVALID_TIMES', 'La sesión debe empezar en :00, :10, :20, :30, :40, :45 o :50');
  }

  // Only PUBLISHED blocks that apply to that exact local date count: in "busy"
  // sync mode the manual blocks are just the base of the subtraction, and a
  // one-time block only covers its own specificDate, not every same weekday.
  const tutorBlocks = selectBookableBlocks(
    await availabilityRepo.findAvailabilityByDay(tutorId, localStart.dayOfWeek),
    schedule,
  ).filter((block) => blockAppliesToDate(block, localStart.isoDate, localStart.dayOfWeek));

  const sessionStartTime = wallClockToEpochDate(localStart);
  const sessionEndTime = wallClockToEpochDate(localEnd);

  const withinBlock = tutorBlocks.some((block) => {
    const bStart = availabilityTimeToComparableDate(block.startTime);
    const bEnd = availabilityTimeToComparableDate(block.endTime);
    if (!bStart || !bEnd) return false;
    return bStart <= sessionStartTime && bEnd >= sessionEndTime;
  });

  if (!withinBlock) {
    policy('OUTSIDE_AVAILABILITY', 'El horario solicitado no está dentro de la disponibilidad del tutor');
  }

  // 4. Tutor schedule config (bufferTime, max hours per day)
  const bufferMinutes = schedule?.bufferTime ?? 15;
  const maxHoursPerDay = maxHoursPerDayOf(schedule);

  // 5. Max HOURS of tutoring per day (the tutor's local day, not UTC): what is
  // already booked that day plus this session must fit.
  const [year, month, day] = localStart.isoDate.split('-').map(Number);
  const dayStart = new Date(zonedWallTimeToTimestamp(year, month, day, 0, tutorTimeZone));
  const dayEnd = new Date(zonedWallTimeToTimestamp(year, month, day + 1, 0, tutorTimeZone));
  const bookedMinutes = await sessionRepo.sumTutorSessionMinutesOnDate(tutorId, dayStart, dayEnd);
  if (bookedMinutes + durationMinutes > maxHoursPerDay * 60) {
    policy('MAX_SESSIONS_REACHED', `El tutor ya alcanzó su máximo de ${maxHoursPerDay} horas de tutoría para este día`);
  }

  return { tutor, schedule, start, end, bufferMinutes, violations };
}

/**
 * Pre-charge check used by create-intent: runs every booking rule (strict)
 * plus a non-locking overlap check, so a slot the server would refuse is
 * refused BEFORE the student pays. It does not hold the slot: two students
 * paying the same slot at the same time still race, and the loser surfaces
 * as SESSION_CONFLICT at fulfilment ("paid but not booked").
 *
 * @throws {Error} with `code` in BOOKING_REFUSAL_CODES
 */
export async function assertSlotBookable(studentId, { tutorId, courseId, startTimestamp, endTimestamp, groupSize = 1 }) {
  const { start, end, bufferMinutes } = await validateBookingRequest(
    studentId,
    { tutorId, courseId, startTimestamp, endTimestamp, groupSize },
  );
  // Pre-charge only: a webhook that lands after the slot started must not
  // turn an already-charged booking into a failure, so fulfilment skips this.
  if (start.getTime() <= Date.now()) {
    throw bookingError('INVALID_TIMES', 'La sesión debe empezar en el futuro');
  }
  const bufferMs = bufferMinutes * 60_000;
  const overlapping = await sessionRepo.findByTutorInRange(
    tutorId,
    new Date(start.getTime() - bufferMs),
    new Date(end.getTime() + bufferMs),
  );
  if (overlapping.length > 0) {
    throw bookingError('SESSION_CONFLICT', 'El tutor ya tiene una sesión en ese horario (incluyendo tiempo de buffer)');
  }
  return { start, end };
}

/**
 * Validates availability and creates a session with the student as first participant.
 *
 * Anti-overbooking checks:
 * 1. The requested time slot must fall within one of the tutor's weekly availability blocks.
 * 2. The tutor must not have an overlapping active session (respecting bufferTime).
 * 3. The tutor must not exceed their max hours of tutoring per day.
 *
 * `options.relaxSlotPolicy` (paid fulfilment only) turns the slot-policy
 * refusals into a Sentry warning; the overlap check is never relaxed.
 */
export async function createSession(studentId, data, options = {}) {
  const { courseId, tutorId, sessionType, startTimestamp, endTimestamp, locationType, notes, topicsToReview } = data;
  const { forceAutoAccept = false, relaxSlotPolicy = false } = options;

  // A group booking carries the seats that were paid for in `maxCapacity`.
  const isGroup = sessionType === 'Group';
  const groupSize = isGroup ? normalizeGroupSize(data.maxCapacity) : 1;

  const { tutor, schedule, start, end, bufferMinutes, violations } = await validateBookingRequest(
    studentId,
    { tutorId, courseId, startTimestamp, endTimestamp, groupSize },
    { relaxSlotPolicy },
  );

  if (violations.length > 0) {
    const codes = violations.map((v) => v.code).join(', ');
    console.warn(
      `[createSession] Paid booking honoured outside the slot rules (${codes}): ` +
      `tutor=${tutorId} student=${studentId} start=${start.toISOString()}`,
    );
    Sentry.withScope((scope) => {
      scope.setTag('domain', 'sessions');
      scope.setTag('issue_type', 'paid_booking_outside_slot_policy');
      scope.setLevel('warning');
      scope.setContext('booking', {
        tutorId,
        studentId,
        courseId,
        startTimestamp: start.toISOString(),
        endTimestamp: end.toISOString(),
        violations,
      });
      Sentry.captureMessage('[createSession] Paid booking honoured outside the slot rules');
    });
  }

  // 7. Determine auto-accept — caller override takes precedence (used by paid-booking flow)
  const autoAccept = forceAutoAccept || (schedule?.autoAcceptSession ?? false);
  const status = autoAccept ? 'Accepted' : 'Pending';

  // 8. Create session + participant atomically (overlap check inside transaction)
  const session = await sessionRepo.createSessionWithParticipant(
    {
      courseId,
      tutorId,
      sessionType: isGroup ? 'Group' : 'Individual',
      maxCapacity: Math.min(groupSize, GROUP_MAX_SIZE),
      startTimestamp: start,
      endTimestamp: end,
      status,
      locationType: locationType || 'Virtual',
      notes: notes || null,
      topicsToReview: topicsToReview || null,
    },
    studentId,
    bufferMinutes,
  );

  // 9. Create pending review placeholder immediately (rating=null, status='pending')
  try {
    await reviewRepo.upsertReview({
      sessionId: session.id,
      studentId,
      tutorId,
      // courseId is the function arg used to create the session above —
      // pass it through so the placeholder carries the same denormalized value.
      courseId,
      rating: null,
      status: 'pending',
      comment: null,
    });
  } catch (err) {
    // Silently continue if review creation fails
  }

  // 10. If auto-accepted, create Google Calendar event
  if (autoAccept) {
    await syncCalendarCreate(session, tutor);
  }

  return session;
}

// ===== BOOK PAID SESSION (post-payment auto-accept flow) =====

/**
 * Book and auto-accept a session that was just paid for.
 *
 * The booking UI only surfaces time slots that fall within the tutor's weekly
 * availability, and `createSession` re-validates that invariant server-side.
 * Because the payment already succeeded by the time this runs, we skip the
 * manual accept/reject step and transition straight to `Accepted`.
 *
 * Side effects (besides those of `createSession`):
 *   - Registers any pre-uploaded attachments.
 *   - Sends the "tutoría confirmada" email (template 7) to tutor and student.
 *   - Creates in-app notifications for both parties.
 *
 * Validation errors bubble up unchanged with their `err.code` set
 * (SELF_BOOKING, TUTOR_NOT_APPROVED, INVALID_TIMES, OUTSIDE_AVAILABILITY,
 *  MAX_SESSIONS_REACHED, SESSION_CONFLICT) so callers can react (e.g. the
 *  Wompi webhook flags business-logic conflicts for manual refund).
 */
export async function bookPaidSession({
  studentId,
  tutorId,
  courseId,
  sessionType = 'Individual',
  maxCapacity,
  startTimestamp,
  endTimestamp,
  locationType = 'Virtual',
  notes = null,
  topicsToReview = null,
  attachments = [],
}) {
  // 1. Create + auto-accept (reuses all validation, overlap/buffer checks,
  //    pending review and Google Calendar event creation from `createSession`)
  const created = await createSession(
    studentId,
    {
      courseId,
      tutorId,
      sessionType,
      maxCapacity,
      startTimestamp,
      endTimestamp,
      locationType,
      notes,
      topicsToReview,
    },
    // Already charged: slot rules were enforced before charging and must not
    // strand the payment now; only a real overlap still refuses.
    { forceAutoAccept: true, relaxSlotPolicy: true },
  );

  // 2. Register attachments server-side when they arrive via the Wompi webhook flow.
  //    The client-driven flow (POST /api/sessions/:id/attachments/register) remains valid
  //    for callers that pass an empty array.
  if (Array.isArray(attachments) && attachments.length > 0) {
    try {
      await sessionAttachmentService.registerAttachments(created.id, attachments);
    } catch (err) {
      console.error('[bookPaidSession] Failed to register attachments:', err.message);
    }
  }

  // 3. Re-fetch so we have the google_meet_link stored by syncCalendarCreate.
  const session = await sessionRepo.findById(created.id);
  const tutor = session.tutor;
  const student = session.participants?.find((p) => p.studentId === studentId)?.student;

  // 4. Fire-and-forget: emails + in-app notifications. On Vercel the function
  //    freezes as soon as the response is sent, so anything still in flight
  //    (the HTTP call to Brevo above all) dies unless it is handed to
  //    waitUntil (a no-op outside Vercel).
  sendSessionConfirmedEmails(session, tutor, student);
  keepAlive(notificationService.notifySessionAccepted(session, tutor?.name || 'Tu tutor'));
  keepAlive(notificationService.notifySessionConfirmedToTutor(session, student?.name || 'Un estudiante'));

  return session;
}

/**
 * Keeps a fire-and-forget promise alive after the response on Vercel.
 * Errors are swallowed here only as a last resort: callers attach their own
 * `.catch` with a meaningful log line.
 */
function keepAlive(promise) {
  if (!promise || typeof promise.then !== 'function') return;
  waitUntil(promise.catch(() => {}));
}

/** Template-7 parameters shared by both recipients of "tutoría confirmada". */
export function sessionConfirmedEmailParams(session, tutor, student) {
  const dateFmt = new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Bogota',
  });
  return {
    tutorName: tutor?.name || '',
    studentName: student?.name || 'Estudiante',
    courseName: session.course?.name || 'Tutoría',
    startTime: dateFmt.format(new Date(session.startTimestamp)),
    endTime: dateFmt.format(new Date(session.endTimestamp)),
    meetLink: session.googleMeetLink || '',
  };
}

/** Sends template-7 "tutoría confirmada" to both tutor and student. */
function sendSessionConfirmedEmails(session, tutor, student) {
  try {
    const base = sessionConfirmedEmailParams(session, tutor, student);

    if (tutor?.email) {
      keepAlive(
        emailService
          .sendSessionConfirmedEmail(tutor.email, { recipientName: tutor.name || '', ...base })
          .catch((err) => console.error(`[session] Confirmation email to tutor failed: ${err.message}`)),
      );
    }
    if (student?.email) {
      keepAlive(
        emailService
          .sendSessionConfirmedEmail(student.email, { recipientName: student.name || 'Estudiante', ...base })
          .catch((err) => console.error(`[session] Confirmation email to student failed: ${err.message}`)),
      );
    }
  } catch (err) {
    console.error(`[session] Error preparing confirmation emails: ${err.message}`);
  }
}

// ===== STATUS TRANSITIONS (Tutor actions) =====

export async function acceptSession(sessionId, tutorId) {
  const session = await getSessionById(sessionId);

  if (session.tutorId !== tutorId) {
    const err = new Error('Solo el tutor asignado puede aceptar esta sesión');
    err.code = 'FORBIDDEN';
    throw err;
  }
  if (session.status !== 'Pending') {
    const err = new Error(`No se puede aceptar una sesión con status "${session.status}"`);
    err.code = 'INVALID_STATUS';
    throw err;
  }

  const updated = await sessionRepo.updateSession(sessionId, { status: 'Accepted' });

  // Create Google Calendar event
  const tutor = await userRepo.findById(tutorId);
  await syncCalendarCreate(updated, tutor);

  // Notify students that session was accepted (fire-and-forget)
  notificationService.notifySessionAccepted(session, tutor?.name || 'Tu tutor');

  return updated;
}

export async function rejectSession(sessionId, tutorId) {
  const session = await getSessionById(sessionId);

  if (session.tutorId !== tutorId) {
    const err = new Error('Solo el tutor asignado puede rechazar esta sesión');
    err.code = 'FORBIDDEN';
    throw err;
  }
  if (session.status !== 'Pending') {
    const err = new Error(`No se puede rechazar una sesión con status "${session.status}"`);
    err.code = 'INVALID_STATUS';
    throw err;
  }

  const updated = await sessionRepo.updateSession(sessionId, { status: 'Rejected' });

  // Notify students that session was rejected (fire-and-forget)
  const tutor = await userRepo.findById(tutorId);
  notificationService.notifySessionRejected(session, tutor?.name || 'Tu tutor');

  return updated;
}

export async function cancelSession(sessionId, userId) {
  const session = await getSessionById(sessionId);

  // The tutor, or the student who booked. A guest of a group session cannot
  // cancel it for everyone: they leave (session-invitation.service).
  const isTutor = session.tutorId === userId;
  const isParticipant = organizerIdOf(session) === userId;

  if (!isTutor && !isParticipant) {
    const err = new Error('No tienes permiso para cancelar esta sesión');
    err.code = 'FORBIDDEN';
    throw err;
  }

  if (session.status === 'Completed' || session.status === 'Canceled' || session.status === 'Rejected') {
    const err = new Error(`No se puede cancelar una sesión con status "${session.status}"`);
    err.code = 'INVALID_STATUS';
    throw err;
  }

  // An admin decides a reported no-show first: it says who is paid what.
  if (session.noShows?.some((n) => n.status === 'Reported')) {
    const err = new Error('Esta tutoría tiene un reporte de inasistencia en revisión');
    err.code = 'INVALID_STATUS';
    throw err;
  }

  // If session has a paid payment, decrement tutor stats before cancelling
  if (session.status === 'Accepted') {
    try {
      const payment = await paymentRepo.findBySessionId(sessionId);
      if (payment && payment.status === 'paid') {
        // Decrement tutor's statistics: numSessions and totalEarning.
        // Uses the tutor payout base (list price when Calico absorbed a
        // coupon), the same figure that was credited on payment.
        await tutorProfileRepo.decrementStats(
          session.tutorId,
          Number(payment.tutorPayoutBase ?? payment.amount),
        );
      }
    } catch (err) {
      console.warn(`Failed to decrement tutor stats for cancelled session: ${err.message}`);
    }
  }

  const updated = await sessionRepo.updateSession(sessionId, { status: 'Canceled' });

  // Notify the other party (fire-and-forget)
  notificationService.notifySessionCancelled(session, userId);

  // Cancel Google Calendar event if it was previously accepted
  if (session.googleCalendarEventId) {
    try {
      await calicoCalendar.cancelTutoringSessionEvent(session.googleCalendarEventId);
    } catch (calErr) {
      console.warn(`Failed to cancel calendar event: ${calErr.message}`);
    }
  }

  return updated;
}

/**
 * Accepted → Completed. Called by the tutor's route, by the student's review
 * (review.service), by the manual proof upload and by the daily job
 * (session-auto-complete.service). The move is conditional, so when two of them
 * meet only one credits the tutor and sends the prompts; the other gets
 * INVALID_STATUS.
 *
 * @param {object} [options]
 * @param {boolean} [options.withReviews] false for a student who cannot log in
 *   (anonymous manual session): nobody would answer the prompts, and asking the
 *   tutor to rate "Anónimo" says nothing about anyone.
 * @param {boolean} [options.promptStudents] false when the completion comes from
 *   the only student's own review: asking them to rate what they just rated is noise.
 * @param {boolean} [options.remindTutor] false to skip the "rate your students"
 *   notification (old sessions the daily job completes late: the pending reviews
 *   are still created, nobody is pinged about something weeks old).
 */
export async function completeSession(
  sessionId,
  tutorId,
  { withReviews = true, promptStudents = true, remindTutor = true } = {},
) {
  const session = await getSessionById(sessionId);

  if (session.tutorId !== tutorId) {
    const err = new Error('Solo el tutor asignado puede completar esta sesión');
    err.code = 'FORBIDDEN';
    throw err;
  }
  if (session.status !== 'Accepted') {
    const err = new Error(`No se puede completar una sesión con status "${session.status}"`);
    err.code = 'INVALID_STATUS';
    throw err;
  }

  // Mark session as completed, unless another trigger just did.
  const moved = await sessionRepo.markCompletedIfAccepted(sessionId);
  if (!moved) {
    const err = new Error('La sesión ya no está aceptada');
    err.code = 'INVALID_STATUS';
    throw err;
  }
  const updated = { ...session, status: 'Completed' };

  // If session has a paid payment, add it to the tutor's earnings (payout base).
  try {
    const payment = await paymentRepo.findBySessionId(sessionId);
    if (payment && payment.status === 'paid') {
      await tutorProfileRepo.addEarnings(
        tutorId,
        Number(payment.tutorPayoutBase ?? payment.amount),
      );
    }
  } catch (err) {
    console.warn(`Failed to add tutor earnings for completed session: ${err.message}`);
  }

  if (!withReviews) return updated;

  // Notify students to leave a review (fire-and-forget)
  if (promptStudents) {
    const tutor = await userRepo.findById(tutorId);
    notificationService.notifySessionCompleted(session, tutor?.name || 'Tu tutor');
  }

  // Remind the tutor to rate their students (reciprocal review, estilo Uber)
  if (remindTutor) notificationService.notifyRateStudents(session);

  // Auto-create pending review placeholders (student → tutor, one per participant)
  const participants = session.participants || [];
  await Promise.all(
    participants.map((p) =>
      reviewRepo.upsertReview({
        sessionId,
        studentId: p.studentId,
        tutorId,
        // session is loaded above with full scalars, so courseId is available.
        courseId: session.courseId,
        rating: null,
        status: 'pending',
        comment: null,
      })
    )
  );

  // Auto-create pending placeholders for the reciprocal direction
  // (tutor → student, one per participant)
  await Promise.all(
    participants.map((p) =>
      studentReviewRepo.createPendingStudentReview(sessionId, tutorId, p.studentId)
    )
  );

  return updated;
}

// ===== GOOGLE CALENDAR SYNC (internal) =====

async function syncCalendarCreate(session, tutor) {
  try {
    // Check if calendar event already exists (created during payment)
    if (session.googleCalendarEventId) {
      console.log(`✓ Calendar event already exists for session ${session.id}: ${session.googleCalendarEventId}`);
      return; // Skip duplicate creation
    }

    const studentEmails = session.participants
      ?.map((p) => p.student?.email)
      .filter(Boolean) || [];

    const courseName = session.course?.name || 'Tutoría';

    const result = await calicoCalendar.createTutoringSessionEvent({
      summary: `Tutoría ${courseName}`,
      description: `Sesión de tutoría agendada a través de Calico.\n\nMateria: ${courseName}\nTutor: ${tutor?.name || tutor?.email}\n\nID de sesión: ${session.id}`,
      startDateTime: session.startTimestamp,
      endDateTime: session.endTimestamp,
      attendees: studentEmails,
      location: session.locationType === 'Virtual' ? 'Google Meet (enlace adjunto)' : 'Por definir',
      tutorEmail: tutor?.email || '',
      tutorName: tutor?.name || '',
      tutorId: tutor?.id || session.tutorId,
    });

    if (result.success && result.eventId) {
      // Store the calendar event ID and Meet link on the session
      const prisma = (await import('../prisma')).default;
      await prisma.session.update({
        where: { id: session.id },
        data: {
          googleCalendarEventId: result.eventId,
          googleMeetLink: result.meetLink,
        },
      });
      
      console.log(` Calendar event created for session ${session.id}: ${result.eventId}, meet: ${result.meetLink || 'none'}`);
      Sentry.addBreadcrumb({
        category: 'calendar',
        message: `Google Calendar event created for session ${session.id}`,
        level: 'info',
        data: { sessionId: session.id, eventId: result.eventId, hasMeet: !!result.meetLink },
      });
    }
  } catch (calErr) {
    // Calendar creation is non-blocking — session is still valid, but we report to Sentry
    const code = calErr?.code || 'CALENDAR_CREATE_FAILED';
    console.warn('Calendar sync failed', { code, sessionId: session.id });
    Sentry.withScope((scope) => {
      scope.setLevel('warning');
      scope.setTags({ domain: 'calendar', service: 'google-calendar', operation: 'sync-create', error_code: code });
      scope.setContext('calendar_context', { sessionId: session.id, tutorId: session.tutorId, courseId: session.courseId });
      Sentry.captureMessage('Calendar synchronization failed');
    });
  }
}
