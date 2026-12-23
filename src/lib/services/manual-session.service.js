/**
 * Manual session service
 *
 * Admin-only flow for tutoring sessions arranged outside Calico. The admin
 * picks a course, one of the tutors offering it and a slot of that tutor's
 * published availability; the price comes from the course. The student may
 * already have an account, and then the session goes to it. Anyone else stays
 * anonymous: an external user reached by phone or WhatsApp tag, who receives the
 * Meet link by email.
 *
 * The student pays outside the platform once the session is over. Uploading the
 * screenshot of that payment is what moves the payment to `paid` and the session
 * to `Completed`, and only then does it count as revenue and credit the tutor.
 */

import { randomBytes, randomUUID } from 'node:crypto';
import prisma from '../prisma';
import * as s3 from '../s3';
import * as userRepository from '../repositories/user.repository';
import * as sessionRepository from '../repositories/session.repository';
import * as paymentRepository from '../repositories/payment.repository';
import * as academicRepository from '../repositories/academic.repository';
import * as availabilityRepository from '../repositories/availability.repository';
import * as reviewRepository from '../repositories/review.repository';
import * as auditService from './admin-audit.service';
import * as couponService from './coupon.service';
import * as packageService from './session-package.service';
import * as calicoCalendar from './calico-calendar.service';
import * as emailService from './email.service';
import * as notificationService from './notification.service';
import { completeSession, sessionConfirmedEmailParams } from './session.service';
import { invalidateAllMetrics } from './admin-metrics.service';
import { normalizePhoneNumber, normalizeWhatsappTag } from '@/shared/utils/phone';
import { acceptsPackages } from '@/shared/payments/package-math';
import { resolveSessionAmount, PricingError } from '../payments/pricing';
import { buildManualSessionSlots, MANUAL_SLOT_DAYS_AHEAD } from '../availability/manual-session-slots';
import {
  MAX_PROOF_FILE_SIZE,
  PROOF_TYPES,
  isProofKeyOfSession,
  proofFolder,
} from '@/shared/payments/manual-payment-proof';

const { ADMIN_ACTIONS } = auditService;

const EXTERNAL_KIND = 'ExternalTemporary';
/** Stored as the name of a student who never registered (DB data, not UI copy). */
export const ANONYMOUS_STUDENT_NAME = 'Anónimo';
/** Older manual sessions could be saved with no email: they got this placeholder domain. */
const PLACEHOLDER_EMAIL_DOMAIN = '@manual.calico.local';

const STUDENT_SEARCH_LIMIT = 6;
const PROOF_UPLOAD_URL_EXPIRY = 300;
const PROOF_VIEW_URL_EXPIRY = 300;
const MS_PER_DAY = 24 * 60 * 60_000;

function manualError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

// ─── Form options ───────────────────────────────────────────────────────

export async function listTutorsForCourse(courseId) {
  return academicRepository.findOfferingTutorsForCourse(courseId);
}

/**
 * What the form may offer for a tutor, and what createManualSession accepts.
 * @see buildManualSessionSlots
 */
export async function getTutorAvailability(tutorId, { now = new Date() } = {}) {
  const [blocks, schedule, sessions] = await Promise.all([
    availabilityRepository.findAvailabilityByUserId(tutorId),
    availabilityRepository.findScheduleByUserId(tutorId),
    // From a day back so the sessions already held today count towards its maximum.
    sessionRepository.findByTutorInRange(
      tutorId,
      new Date(now.getTime() - MS_PER_DAY),
      new Date(now.getTime() + (MANUAL_SLOT_DAYS_AHEAD + 2) * MS_PER_DAY),
    ),
  ]);
  return buildManualSessionSlots({ blocks, schedule, sessions, now });
}

// ─── Listing ────────────────────────────────────────────────────────────

function isExternal(user) {
  return user?.kind === EXTERNAL_KIND;
}

function isPlaceholderEmail(email) {
  return String(email ?? '').endsWith(PLACEHOLDER_EMAIL_DOMAIN);
}

function toStudentContact(student) {
  return {
    name: student.name,
    external: isExternal(student),
    phoneNumber: student.phoneNumber ?? null,
    whatsappTag: student.whatsappTag ?? null,
    email: isPlaceholderEmail(student.email) ? null : student.email,
  };
}

/** Explicit shape for the admin: never the S3 key, only whether there is a proof. */
function toManualSessionRow(session) {
  const student = session.participants?.[0]?.student ?? null;
  const payment = session.payments?.[0] ?? null;
  return {
    id: session.id,
    status: session.status,
    startTimestamp: session.startTimestamp,
    endTimestamp: session.endTimestamp,
    meetLink: session.googleMeetLink ?? null,
    course: session.course,
    tutor: session.tutor,
    student: student && toStudentContact(student),
    materialsCount: session._count?.materials ?? 0,
    payment: payment && {
      status: payment.status,
      amount: Number(payment.amount),
      originalAmount: payment.originalAmount == null ? Number(payment.amount) : Number(payment.originalAmount),
      discountAmount: payment.discountAmount == null ? 0 : Number(payment.discountAmount),
      couponCode: payment.coupon?.code ?? null,
      package: payment.package ? {
        id: payment.package.id,
        committedHours: payment.package.committedMinutes / 60,
        discountPercent: Number(payment.package.discountPercent),
      } : null,
      hasProof: Boolean(payment.proofS3Key),
      proofUploadedAt: payment.proofUploadedAt ?? null,
    },
  };
}

export async function listManualSessions({ limit, offset } = {}) {
  const { rows, total } = await sessionRepository.findManualSessions({ limit, offset });
  return { sessions: rows.map(toManualSessionRow), total };
}

// ─── Creation ───────────────────────────────────────────────────────────

/**
 * People matching what the admin is typing in the email field. A whole email comes
 * first, so the form can say it is already registered however many others match.
 * Placeholder emails are left out: nobody can be reached there.
 */
export async function searchStudents(query) {
  const [exact, matches] = await Promise.all([
    userRepository.findContactByEmail(query),
    userRepository.searchContacts(query, STUDENT_SEARCH_LIMIT),
  ]);
  const others = matches.filter((student) => student.email !== exact?.email);
  return [...(exact ? [exact] : []), ...others]
    .filter((student) => !isPlaceholderEmail(student.email))
    .slice(0, STUDENT_SEARCH_LIMIT)
    .map(toStudentContact);
}

/**
 * What the form adds to a student on file. The tag is only ours, so the latest
 * one wins. An external user keeps the latest phone and email, since that is how
 * we reach them; a registered account only gains a phone it lacks and never has
 * what its owner wrote replaced. A phone or email held by someone else is unique
 * in the table, so it stays where it is.
 */
function contactChanges(user, { phoneNumber, whatsappTag, email }, { phoneTaken, emailTaken }) {
  const changes = {};
  if (whatsappTag) changes.whatsappTag = whatsappTag;
  if (phoneNumber && !phoneTaken && (isExternal(user) || !user.phoneNumber)) changes.phoneNumber = phoneNumber;
  if (isExternal(user) && user.email !== email && !emailTaken) changes.email = email;
  return changes;
}

/**
 * The account behind this email or phone. A student who already has one keeps
 * it, so the session shows up in their profile and they can review it. Anyone
 * else becomes an anonymous external user, who cannot log in: without a phone or
 * a WhatsApp tag nobody could collect the payment. A placeholder never wins over
 * a registered account, and when phone and email point at two different
 * registered people the admin must fix the data: guessing would attach the
 * session to the wrong student.
 *
 * Nothing is written to an existing user here: `changes` is for the caller to
 * apply once it knows the student can take this session.
 */
async function resolveStudent({ phoneNumber, whatsappTag: rawTag, email }) {
  if (phoneNumber && !normalizePhoneNumber(phoneNumber)) throw manualError('INVALID_STUDENT_PHONE');
  const whatsappTag = rawTag ? normalizeWhatsappTag(rawTag) : null;
  if (rawTag && !whatsappTag) throw manualError('INVALID_WHATSAPP_TAG');

  const [byPhone, byEmail] = await Promise.all([
    userRepository.findByPhoneNumber(phoneNumber),
    userRepository.findByEmail(email),
  ]);

  let existing = byPhone ?? byEmail;
  if (byPhone && byEmail && byPhone.id !== byEmail.id) {
    if (!isExternal(byPhone) && !isExternal(byEmail)) throw manualError('STUDENT_CONTACT_CONFLICT');
    existing = isExternal(byPhone) ? byEmail : byPhone;
  }

  if (existing) {
    return {
      user: existing,
      created: false,
      changes: contactChanges(existing, { phoneNumber, whatsappTag, email }, {
        phoneTaken: Boolean(byPhone),
        emailTaken: Boolean(byEmail),
      }),
    };
  }

  if (!phoneNumber && !whatsappTag) throw manualError('STUDENT_CONTACT_REQUIRED');

  try {
    const user = await userRepository.create({
      name: ANONYMOUS_STUDENT_NAME,
      email,
      phoneNumber: phoneNumber || null,
      whatsappTag,
      passwordHash: null,
      role: 'STUDENT',
      kind: EXTERNAL_KIND,
      isEmailVerified: false,
      terms: false,
    });
    return { user, created: true };
  } catch (err) {
    if (err.code === 'P2002') {
      const user = (await userRepository.findByPhoneNumber(phoneNumber)) ?? (await userRepository.findByEmail(email));
      if (user) return { user, created: false };
    }
    throw err;
  }
}

async function createCalendarEvent(session, studentEmail) {
  const tutor = session.tutor;
  const student = session.participants?.[0]?.student;
  const courseName = session.course?.name || 'Tutoría';

  try {
    const result = await calicoCalendar.createTutoringSessionEvent({
      summary: `Tutoría ${courseName}`,
      description: [
        'Tutoría registrada manualmente por el equipo de Calico.',
        '',
        `Materia: ${courseName}`,
        `Tutor: ${tutor?.name || tutor?.email || session.tutorId}`,
        `Estudiante: ${student?.name || 'Estudiante'}`,
        '',
        `ID de sesión: ${session.id}`,
      ].join('\n'),
      startDateTime: session.startTimestamp,
      endDateTime: session.endTimestamp,
      attendees: [{ email: studentEmail, displayName: student?.name || studentEmail }],
      location: 'Google Meet (enlace adjunto)',
      tutorEmail: tutor?.email || '',
      tutorName: tutor?.name || '',
      tutorId: tutor?.id || session.tutorId,
    });

    if (result.success && result.eventId) {
      await prisma.session.update({
        where: { id: session.id },
        data: {
          googleCalendarEventId: result.eventId,
          googleMeetLink: result.meetLink,
        },
      });
    }

    return result;
  } catch (err) {
    console.warn(`[manual-session] Calendar creation failed for session ${session.id}: ${err.message}`);
    return {
      success: false,
      eventId: null,
      meetLink: null,
      warning: err.message,
    };
  }
}

/**
 * The email is the only way an anonymous student gets the link, so it is awaited
 * and its outcome reported: when it fails the admin must know to send it by hand.
 */
async function sendConfirmationEmails(session, tutor, student, studentEmail) {
  const params = sessionConfirmedEmailParams(session, tutor, {
    name: isExternal(student) ? null : student.name,
  });
  const [toStudent, toTutor] = await Promise.allSettled([
    emailService.sendSessionConfirmedEmail(studentEmail, { recipientName: params.studentName, ...params }),
    emailService.sendSessionConfirmedEmail(tutor.email, { recipientName: tutor.name || '', ...params }),
  ]);
  for (const outcome of [toStudent, toTutor]) {
    if (outcome.status === 'rejected') {
      console.error(`[manual-session] Confirmation email failed for session ${session.id}: ${outcome.reason?.message}`);
    }
  }
  return { student: toStudent.status === 'fulfilled', tutor: toTutor.status === 'fulfilled' };
}

/**
 * The in-app notices of a booking paid on the platform (bookPaidSession): the
 * tutor sees it in their notifications and a student with an account too. An
 * anonymous student cannot log in, so only the tutor gets one then. notify()
 * never throws, so awaiting cannot fail the creation.
 */
async function notifyParties(session, tutor, student) {
  const external = isExternal(student);
  await Promise.all([
    notificationService.notifySessionConfirmedToTutor(
      session,
      external ? ANONYMOUS_STUDENT_NAME : student.name || 'Un estudiante',
    ),
    external ? null : notificationService.notifySessionAccepted(session, tutor.name || 'Tu tutor'),
  ]);
}

/**
 * The pending review a platform booking creates up front (createSession), so the
 * student with an account is asked to rate it. An anonymous student cannot
 * review, as in completeIfOver.
 */
async function createPendingReview(session, student, courseId) {
  if (isExternal(student)) return;
  try {
    await reviewRepository.upsertReview({
      sessionId: session.id,
      studentId: student.id,
      tutorId: session.tutorId,
      courseId,
      rating: null,
      status: 'pending',
      comment: null,
    });
  } catch (err) {
    console.warn(`[manual-session] Pending review creation failed for session ${session.id}: ${err.message}`);
  }
}

export async function createManualSession({
  adminId,
  tutorId,
  courseId,
  student,
  startTimestamp,
  durationMinutes,
  notes,
  couponCode = null,
  packageId = null,
  newPackageHours = null,
  exceptionalSlot = false,
  request,
  now = new Date(),
}) {
  // A session uses a coupon OR a package (hours agreement), never both.
  if (couponCode && (packageId || newPackageHours)) throw manualError('PACKAGE_WITH_COUPON');
  if (packageId && newPackageHours) throw manualError('INVALID_INPUT');

  const tutor = await userRepository.findById(tutorId);
  if (!tutor?.isTutorApproved || !tutor.isActive) throw manualError('TUTOR_NOT_APPROVED');

  const offering = await academicRepository.findTutorCourse(tutorId, courseId);
  if (offering?.status !== 'Approved') throw manualError('COURSE_NOT_OFFERED');

  // A tutor who does not agree with the discount gets no new packages; the
  // ones they already have go on until their hours are used.
  if (newPackageHours && !acceptsPackages(await availabilityRepository.findScheduleByUserId(tutorId))) {
    throw manualError('PACKAGE_TUTOR_DECLINED');
  }

  const start = new Date(startTimestamp);
  const end = new Date(start.getTime() + durationMinutes * 60_000);

  // Normal case: the same list the form offered, recomputed now (the slot may
  // have been taken). Exceptional slot: the admin already agreed a time with the
  // tutor outside their published availability (or they have none yet), so only
  // two rules remain: it starts in the future and it does not overlap another
  // active session of the tutor (checked atomically on insert, no buffer).
  let bufferMinutes = 0;
  if (exceptionalSlot) {
    if (Number.isNaN(start.getTime()) || start.getTime() <= now.getTime()) throw manualError('SLOT_IN_PAST');
  } else {
    const availability = await getTutorAvailability(tutorId, { now });
    const slot = availability.days
      .flatMap((day) => day.slots)
      .find((candidate) => candidate.startTimestamp === start.toISOString());
    if (!slot?.durations.includes(durationMinutes)) throw manualError('SLOT_NOT_AVAILABLE');
    ({ bufferMinutes } = availability);
  }

  // Server-authoritative price: the tutor's price per hour × duration, as in checkout.
  let amount;
  try {
    ({ amount } = await resolveSessionAmount({ tutorId, courseId, startTimestamp: start, endTimestamp: end }));
  } catch (err) {
    if (err instanceof PricingError) throw manualError(err.code);
    throw err;
  }

  const { user: found, created: createdStudent, changes = {} } = await resolveStudent(student);
  if (found.id === tutorId) throw manualError('SELF_BOOKING');

  const contactFieldsUpdated = Object.keys(changes);
  const studentUser = contactFieldsUpdated.length > 0 ? await userRepository.update(found.id, changes) : found;

  // Coupon: same rules as the online checkout (validity, limits, first
  // session, absorber), checked against this student. A use is reserved
  // before anything is created and approved together with the payment;
  // any failure in between gives it back.
  // Package: an existing one of this same student, tutor and course, or a new
  // one created with this first session (discarded if the booking fails).
  let pkg = null;
  let createdPackage = false;
  if (packageId) {
    pkg = await packageService.resolveForBooking({
      packageId, studentId: studentUser.id, tutorId, courseId, durationMinutes,
    });
  } else if (newPackageHours) {
    pkg = await packageService.createForBooking({
      adminId, studentId: studentUser.id, tutorId, courseId, hours: newPackageHours, durationMinutes,
    });
    createdPackage = true;
  }

  let discount = null;
  if (pkg) {
    discount = { pkg, pricing: packageService.pricingFor(pkg, amount) };
  } else if (couponCode) {
    const intentReference = `MANUAL-${randomUUID()}`;
    const reserved = await couponService.reserveForIntent({
      code: couponCode,
      userId: studentUser.id,
      originalAmount: amount,
      intentReference,
    });
    discount = { ...reserved, intentReference };
  }
  let result;
  try {
    result = await bookManualSession({
      adminId, tutor, tutorId, courseId, student, studentUser, start, end, notes, amount,
      bufferMinutes, durationMinutes, createdStudent, contactFieldsUpdated, discount, createdPackage,
      exceptionalSlot, request,
    });
  } catch (err) {
    if (discount?.intentReference) await couponService.releaseByReference(discount.intentReference);
    if (createdPackage) await packageService.discardUnused(pkg.id).catch(() => {});
    throw err;
  }
  if (createdPackage) {
    await auditService.logAction({
      adminId,
      action: ADMIN_ACTIONS.SESSION_PACKAGE_CREATE,
      targetType: 'SessionPackage',
      targetId: pkg.id,
      payload: {
        studentId: studentUser.id,
        tutorId,
        courseId,
        committedMinutes: pkg.committedMinutes,
        discountPercent: Number(pkg.discountPercent),
        tutorSharePercent: Number(pkg.tutorSharePercent),
      },
      request,
    });
  }
  return result;
}

async function bookManualSession({
  adminId, tutor, tutorId, courseId, student, studentUser, start, end, notes, amount,
  bufferMinutes, durationMinutes, createdStudent, contactFieldsUpdated, discount, createdPackage,
  exceptionalSlot, request,
}) {
  const created = await sessionRepository.createSessionWithParticipant(
    {
      courseId,
      tutorId,
      sessionType: 'Individual',
      maxCapacity: 1,
      startTimestamp: start,
      endTimestamp: end,
      status: 'Accepted',
      locationType: 'Virtual',
      notes: notes || 'Tutoría registrada manualmente por administración.',
      topicsToReview: null,
      source: 'ManualAdmin',
      manualCreatedById: adminId,
    },
    studentUser.id,
    bufferMinutes,
  );

  let session = await sessionRepository.findById(created.id);
  const calendar = await createCalendarEvent(session, student.email);
  session = await sessionRepository.findById(created.id);

  // Without a coupon: list price = charged = payout base. With one, the
  // breakdown comes from coupon-math (who absorbs it decides the tutor's base).
  // A 100 % coupon leaves nothing to collect: the payment is born paid.
  const pricing = discount?.pricing;
  const paymentData = {
    sessionId: session.id,
    studentId: studentUser.id,
    tutorId,
    amount: pricing ? pricing.finalAmount : amount,
    originalAmount: amount,
    discountAmount: pricing ? pricing.discountAmount : 0,
    tutorPayoutBase: pricing ? pricing.tutorPayoutBase : amount,
    couponId: discount?.coupon?.id ?? null,
    packageId: discount?.pkg?.id ?? null,
    status: pricing && pricing.finalAmount === 0 ? 'paid' : 'pending',
    wompiId: null,
  };
  const payment = discount?.coupon
    ? (await paymentRepository.createWithCouponRedemption(paymentData, {
      intentReference: discount.intentReference,
      couponId: discount.coupon.id,
      userId: studentUser.id,
    })).payment
    : await paymentRepository.create(paymentData);

  const emails = await sendConfirmationEmails(session, tutor, studentUser, student.email);
  await notifyParties(session, tutor, studentUser);
  await createPendingReview(session, studentUser, courseId);

  await auditService.logAction({
    adminId,
    action: ADMIN_ACTIONS.MANUAL_SESSION_CREATE,
    targetType: 'Session',
    targetId: session.id,
    request,
    payload: {
      tutorId,
      courseId,
      studentId: studentUser.id,
      createdStudent,
      studentKind: studentUser.kind,
      contactFieldsUpdated,
      paymentId: payment.id,
      paymentStatus: payment.status,
      amount: Number(payment.amount),
      originalAmount: amount,
      coupon: discount?.coupon ? {
        code: discount.coupon.code,
        discountAmount: discount.pricing.discountAmount,
        absorber: discount.pricing.absorber,
      } : null,
      package: discount?.pkg ? {
        id: discount.pkg.id,
        created: Boolean(createdPackage),
        committedMinutes: discount.pkg.committedMinutes,
        discountPercent: Number(discount.pkg.discountPercent),
        tutorSharePercent: Number(discount.pkg.tutorSharePercent),
        discountAmount: discount.pricing.discountAmount,
        tutorPayoutBase: discount.pricing.tutorPayoutBase,
      } : null,
      durationMinutes,
      exceptionalSlot: Boolean(exceptionalSlot),
      calendarEventId: session.googleCalendarEventId || calendar.eventId || null,
      calendarWarning: calendar.warning || null,
      emails,
    },
  });

  return {
    session: toManualSessionRow(await sessionRepository.findManualSessionById(session.id)),
    createdStudent,
    calendarWarning: calendar.warning || null,
    emails,
  };
}

// ─── Payment proof ──────────────────────────────────────────────────────

async function loadManualPayment(sessionId) {
  const payment = await paymentRepository.findBySessionId(sessionId);
  if (!payment) throw manualError('PAYMENT_NOT_FOUND');
  if (payment.session?.source !== 'ManualAdmin') throw manualError('PAYMENT_IS_NOT_MANUAL');
  return payment;
}

function assertPayable(payment) {
  if (payment.status === 'paid') throw manualError('PAYMENT_ALREADY_PAID');
  if (payment.status !== 'pending' || ['Canceled', 'Rejected'].includes(payment.session?.status)) {
    throw manualError('SESSION_NOT_PAYABLE');
  }
}

/**
 * Presigned PUT for the screenshot. The browser must send the returned
 * `contentType` and `x-amz-tagging: status=unconfirmed`, then register the file
 * with attachPaymentProof; the lifecycle rule cleans what is never registered.
 */
export async function generatePaymentProofUploadUrl({ sessionId, mimeType, fileSize }) {
  const extension = PROOF_TYPES[mimeType];
  if (!extension) throw manualError('PROOF_INVALID_TYPE');
  if (!Number.isInteger(fileSize) || fileSize <= 0 || fileSize > MAX_PROOF_FILE_SIZE) {
    throw manualError('PROOF_TOO_LARGE');
  }

  assertPayable(await loadManualPayment(sessionId));

  const s3Key = `${proofFolder(sessionId)}${randomBytes(6).toString('hex')}.${extension}`;
  const uploadUrl = await s3.generateUploadUrl(s3Key, mimeType, {
    expiresIn: PROOF_UPLOAD_URL_EXPIRY,
    contentLength: fileSize,
    tagging: 'status=unconfirmed',
  });
  return { uploadUrl, s3Key, contentType: mimeType };
}

/**
 * A paid session that already ended is over. One whose proof arrives early stays
 * Accepted: it reaches the tutor's payouts on its own once it ends, by date, and
 * the same rule covers this step failing, so that never undoes the payment.
 */
async function completeIfOver(sessionId, payment) {
  const { status, endTimestamp } = payment.session;
  if (status !== 'Accepted' || new Date(endTimestamp).getTime() > Date.now()) return;
  try {
    const row = await sessionRepository.findManualSessionById(sessionId);
    await completeSession(sessionId, payment.tutorId, {
      withReviews: !isExternal(row?.participants?.[0]?.student),
    });
  } catch (err) {
    console.error(`[manual-session] Failed to complete session ${sessionId}: ${err.message}`);
  }
}

/**
 * Store the uploaded screenshot, mark the payment as paid and complete the
 * session: from here on it counts as revenue and is credited to the tutor.
 * Retrying with the same file is a no-op, so a lost response cannot fail or
 * credit twice.
 */
export async function attachPaymentProof({ sessionId, s3Key, adminId, request }) {
  const payment = await loadManualPayment(sessionId);
  const alreadyDone = () => payment.status === 'paid' && payment.proofS3Key === s3Key;

  if (!alreadyDone()) {
    assertPayable(payment);
    if (!isProofKeyOfSession(s3Key, sessionId)) throw manualError('PROOF_KEY_INVALID');

    let head;
    try {
      head = await s3.headObject(s3Key);
    } catch (err) {
      if (err.code === 'NOT_FOUND') throw manualError('PROOF_NOT_UPLOADED');
      throw err;
    }
    if (!PROOF_TYPES[head.contentType]) throw manualError('PROOF_INVALID_TYPE');
    if (typeof head.contentLength === 'number' && head.contentLength > MAX_PROOF_FILE_SIZE) {
      throw manualError('PROOF_TOO_LARGE');
    }

    const updated = await paymentRepository.markManualPaymentPaid(payment.id, {
      tutorId: payment.tutorId,
      tutorPayoutBase: Number(payment.tutorPayoutBase ?? payment.amount),
      proofS3Key: s3Key,
    });
    if (!updated) throw manualError('PAYMENT_ALREADY_PAID');

    await completeIfOver(sessionId, payment);
    invalidateAllMetrics();

    // Awaited: an object left as `unconfirmed` would be deleted by the lifecycle
    // rule, and this file is the only evidence of the payment.
    try {
      await s3.setObjectTags(s3Key, { status: 'confirmed' });
    } catch (err) {
      console.error(`[manual-session] Failed to confirm the proof tag of session ${sessionId}: ${err.message}`);
    }

    await auditService.logAction({
      adminId,
      action: ADMIN_ACTIONS.MANUAL_SESSION_PAYMENT_CONFIRM,
      targetType: 'Payment',
      targetId: payment.id,
      request,
      payload: {
        sessionId,
        tutorId: payment.tutorId,
        studentId: payment.studentId,
        amount: Number(payment.amount),
        proofS3Key: s3Key,
      },
    });
  }

  return toManualSessionRow(await sessionRepository.findManualSessionById(sessionId));
}

/** Short-lived URL to look at the proof; the bucket prefix is private. */
export async function getPaymentProofUrl({ sessionId }) {
  const payment = await loadManualPayment(sessionId);
  if (!payment.proofS3Key) throw manualError('PROOF_NOT_FOUND');
  return s3.generateDownloadUrl(payment.proofS3Key, PROOF_VIEW_URL_EXPIRY);
}
