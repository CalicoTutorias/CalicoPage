/**
 * Email Service - Brevo (SendinBlue) Integration
 * Handles all transactional email sending for the application.
 *
 * Environment variables required:
 *   BREVO_API_KEY        – Brevo API key (xkeysib-…)
 *   BREVO_SENDER_EMAIL   – Verified sender address
 *   BREVO_SENDER_NAME    – Display name shown in emails
 */

import * as Sentry from '@sentry/nextjs';
import { sanitizeReturnTo } from '@/shared/utils/returnTo';
import { sessionInvitationEmail } from '../emails/session-invitation';
import { sessionRescheduleEmail } from '../emails/session-reschedule';
import { sessionChatEmail } from '../emails/session-chat';
import { tutorConfirmationEmail } from '../emails/tutor-confirmation';

const BREVO_API_URL = 'https://api.sendinblue.com/v3/smtp/email';

// ---------------------------------------------------------------------------
// Template IDs — update these after creating templates in Brevo dashboard
// ---------------------------------------------------------------------------
const TEMPLATE_IDS = {
  EMAIL_VERIFICATION: 2,         // params: EMAIL, NAME, VERIFICATION_LINK
  // Verificar el correo universitario (sello "Uniandes"). HTML: docs/emails/university-email-verification.html
  // Si vuelve a null se usa EMAIL_VERIFICATION con el link de la verificación universitaria.
  UNIVERSITY_EMAIL_VERIFICATION: 22, // params: EMAIL, NAME, VERIFICATION_LINK, UNIVERSITY_NAME
  PASSWORD_RESET_LINK: 4,        // params: NAME, RESET_LINK
  PASSWORD_CHANGED: 3,           // params: NAME
  TUTOR_APPLICATION_ADMIN: 5,    // params: APPLICANT_NAME, APPLICANT_EMAIL, REASONS, SUBJECTS, CONTACT_INFO
  SESSION_CONFIRMED: 7,          // params: RECIPIENT_NAME, TUTOR_NAME, STUDENT_NAME, COURSE_NAME, START_TIME, END_TIME, MEET_LINK
  SESSION_CANCELLED: 8,          // params: RECIPIENT_NAME, TUTOR_NAME, STUDENT_NAME, COURSE_NAME, START_TIME, CANCELLATION_REASON
  SESSION_CANCELLED_ADMIN: 9,    // params: TUTOR_NAME, STUDENT_NAME, COURSE_NAME, START_TIME, CANCELLATION_REASON, REFUND_METHOD, ORIGINAL_AMOUNT, PAYMENT_REFERENCE, SESSION_ID
  COURSE_REQUEST_ADMIN: 10,      // params: TUTOR_NAME, TUTOR_ID, TUTOR_EMAIL, IS_EXISTING_TUTOR, COURSES_SUMMARY
  TUTOR_APPLICATION_APPROVED: 15 , // params: TUTOR_NAME, APPROVED_COURSES_LIST, REJECTED_COURSES_LIST, NEXT_STEPS_LINK
  TUTOR_APPLICATION_REJECTED: 13, // params: TUTOR_NAME, REJECTION_REASON, REAPPLY_LINK
  TUTOR_SUSPENDED: 14,            // params: TUTOR_NAME, SUSPENSION_REASON, CONTACT_EMAIL
  COURSE_AVAILABLE_NOTIFY: 12,     // params: STUDENT_NAME, COURSE_NAME, COURSE_CODE, COURSE_LINK
  // Recordatorio "pon tu horario o no apareces en la lista de tutores".
  // HTML de la plantilla: docs/emails/tutor-availability-reminder.html
  // Si vuelve a null, el envío falla con EMAIL_TEMPLATE_NOT_CONFIGURED (503 en admin).
  TUTOR_AVAILABILITY_REMINDER: 16, // params: TUTOR_NAME, AVAILABILITY_LINK, THRESHOLD_HOURS, WINDOW_DAYS, FREE_HOURS, MIN_LISTING_HOURS, CONTACT_EMAIL
  // Aviso "hay estudiantes esperando esta materia, ¿la puedes dictar?" que un
  // admin manda desde Personas → Reclutamiento (plan F9.2).
  // Plantilla "Course Recruit - Tutor : TUTOR_COURSE_RECRUIT", creada por la API
  // el 2026-12-22. HTML de referencia: docs/emails/tutor-course-recruit.html
  // Si vuelve a null, el envío falla con EMAIL_TEMPLATE_NOT_CONFIGURED (503 en admin).
  TUTOR_COURSE_RECRUIT: 23, // params: TUTOR_NAME, COURSE_NAME, COURSE_CODE, WAITING, REQUEST_LINK, CONTACT_EMAIL
  // Aviso "te quedan horas de tu paquete y se vencen" (plan F5-B). Plantilla
  // "Package Expiring - Student : PACKAGE_EXPIRING", creada por la API el
  // 2026-12-22. HTML de referencia: docs/emails/package-expiring.html
  // Si vuelve a null, solo sale el aviso en la campana.
  PACKAGE_EXPIRING: 24, // params: STUDENT_NAME, HOURS_LEFT, COURSE_NAME, TUTOR_NAME, LAST_DAY, BOOK_LINK, CONTACT_EMAIL

  // Invitación a una tutoría grupal. Mientras sea null el correo sale con el
  // HTML de src/lib/emails/session-invitation.js (sin plantilla en Brevo); si
  // se crea la plantilla, basta poner aquí su ID.
  // params: INVITER_NAME, COURSE_NAME, TUTOR_NAME, START_TIME, END_TIME, INVITATION_LINK
  SESSION_INVITATION: null,

  // ─── Confirmación del tutor. Mientras sean null se envía el HTML de
  // src/lib/emails/tutor-confirmation.js. Para usar plantillas de Brevo, crearlas
  // con docs/emails/session-tutor-*.html y poner aquí su ID.
  // params de todas: RECIPIENT_NAME, STUDENT_NAME, TUTOR_NAME, SESSION_TYPE, COURSE_NAME, DATE, TIME, MODALITY
  SESSION_TUTOR_REQUEST: null,   // + TOPICS, TIME_TO_ANSWER, RESPOND_BY, CONFIRM_LINK, DECLINE_LINK
  SESSION_TUTOR_CONFIRMED: null, // + MEET_LINK, SESSION_LINK
  SESSION_TUTOR_DECLINED: null,  // + REASON, ALTERNATIVES [{ NAME, DETAIL }], MONEY, CAN_ACT, ACTION_LINK
  // El tutor no respondió a tiempo. HTML en docs/emails/session-timeout-*.html
  SESSION_TIMEOUT_OPTIONS: null,  // + ALTERNATIVES, LIMIT, MONEY, ACTION_LINK
  SESSION_TIMEOUT_NONE: null,     // + MONEY, CAN_ACT, ACTION_LINK, WHATSAPP_LINK
  SESSION_TIMEOUT_REMINDER: null, // + ALTERNATIVES (una), LIMIT, MINUTES_LEFT, MONEY, ACTION_LINK

  // ─── Eventos (repasos). HTML en docs/emails/event-*.html.
  // Si alguno vuelve a null, sendEventEmail lanza EMAIL_TEMPLATE_NOT_CONFIGURED
  // (los recordatorios de admin responden 503; la confirmación de inscripción
  // se omite con un warning).
  EVENT_REGISTRATION_CONFIRMED: 18, // params: NAME, EVENT_TITLE, EVENT_DATE, EVENT_TIME, TUTORS, MEETING_URL, LOCATION, AMOUNT, EVENT_URL (+ adjunto .ics)
  EVENT_REMINDER: 19,               // params: NAME, EVENT_TITLE, EVENT_DATE, EVENT_TIME, TUTORS, MEETING_URL, LOCATION, EVENT_URL
  EVENT_CANCELED: 20,               // params: NAME, EVENT_TITLE, EVENT_DATE, EVENT_TIME, CANCEL_REASON, AMOUNT, EVENTS_URL
  EVENT_SURVEY_REMINDER: 21,        // params: NAME, EVENT_TITLE, TUTORS, SURVEY_URL
  // Aviso a inscritos al confirmar hora / generar Meet / poner WhatsApp. HTML: docs/emails/event-details-updated.html
  // Mientras sea null se usa la plantilla EVENT_REMINDER. params: los de EVENT_REMINDER + LINK_KIND, TIME_PENDING (+ adjunto .ics)
  EVENT_DETAILS_UPDATED: null,
  // Variantes según los links del repaso (event-email.service elige la que toca):
  //   _WHATSAPP = solo grupo de WhatsApp (HTML: docs/emails/<base>-whatsapp.html)
  //   _BOTH     = Meet/Zoom + grupo de WhatsApp (HTML: docs/emails/<base>-meet-whatsapp.html)
  // Solo Meet/Zoom (o presencial) usa la plantilla base. Mientras una variante
  // sea null se usa la base. params: los de la base + WHATSAPP_URL.
  EVENT_REGISTRATION_CONFIRMED_WHATSAPP: null,
  EVENT_REGISTRATION_CONFIRMED_BOTH: null,
  EVENT_REMINDER_WHATSAPP: null,
  EVENT_REMINDER_BOTH: null,
  EVENT_DETAILS_UPDATED_WHATSAPP: null,
  EVENT_DETAILS_UPDATED_BOTH: null,
};

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Truncate text to a safe length for email templates.
 * Avoids breaking email layouts on mobile clients (Gmail, Outlook app).
 */
function truncateForEmail(text, maxLength = 150) {
  if (!text) return '';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength).trimEnd() + '...';
}

function getConfig() {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME || 'Calico';

  if (!apiKey) {
    throw new Error('BREVO_API_KEY environment variable is not configured');
  }
  if (!senderEmail) {
    throw new Error('BREVO_SENDER_EMAIL environment variable is not configured');
  }

  return { apiKey, senderEmail, senderName };
}

/**
 * Low-level email sender via Brevo transactional API.
 * All other public functions delegate to this one.
 */
async function sendBrevoEmail({ to, templateId, params, attachment, subject, htmlContent }) {
  const { apiKey, senderEmail, senderName } = getConfig();

  // A Brevo template, or (without one) the subject + HTML written in code.
  const content = templateId != null ? { templateId, params } : { subject, htmlContent };
  const body = {
    sender: { name: senderName, email: senderEmail },
    to: Array.isArray(to) ? to : [to],
    ...content,
    ...(attachment ? { attachment } : {}),
  };

  const response = await fetch(BREVO_API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'api-key': apiKey,
      accept: 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('[EmailService] Brevo API error:', response.status, errorText);
    const err = new Error(`Brevo email failed (${response.status}): ${errorText}`);
    Sentry.captureException(err, {
      level: 'error',
      tags: {
        domain: 'email',
        service: 'email',
        provider: 'brevo',
        templateId: String(templateId),
        httpStatus: String(response.status),
      },
      extra: {
        templateId,
        errorText,
      },
    });
    throw err;
  }

  return { success: true };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Send email verification link after registration.
 *
 * @param {string} email          Recipient email
 * @param {string} name           Recipient display name
 * @param {string} verificationToken  Hex token embedded in the link
 * @param {{ returnTo?: unknown }} [options]  Where to land after confirming. It
 *   travels in the link because the email is often opened in another browser
 *   (e.g. a phone's mail app), where the pending-booking handoff does not exist.
 */
export async function sendVerificationEmail(email, name, verificationToken, { returnTo = null } = {}) {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const safeReturnTo = sanitizeReturnTo(returnTo);
  // Point to the frontend confirmation page (NOT the API directly). The page
  // requires an explicit user click that issues a POST to verify. Email
  // security scanners (e.g. Microsoft Defender Safe Links) only perform GET
  // prefetches and do not click buttons, so they no longer auto-verify
  // accounts before the user opens the email.
  const verificationLink = `${baseUrl}/auth/confirm-email?token=${encodeURIComponent(verificationToken)}`
    + (safeReturnTo ? `&returnTo=${encodeURIComponent(safeReturnTo)}` : '');

  return sendBrevoEmail({
    to: [{ email, name }],
    templateId: TEMPLATE_IDS.EMAIL_VERIFICATION,
    params: {
      EMAIL: email,
      NAME: name,
      VERIFICATION_LINK: verificationLink,
    },
  });
}

/**
 * Send the link that verifies a university email (the "verified Uniandes"
 * badge). Like the account verification, it points to a frontend page that
 * needs an explicit click, so mail scanners that prefetch links don't verify it.
 * Until its own Brevo template exists it reuses the account-verification one.
 *
 * @param {string} email           The university email being verified
 * @param {string} name            Recipient display name
 * @param {string} token           Raw token for the link (only its hash is stored)
 * @param {string} universityName  e.g. "Universidad de los Andes"
 */
export async function sendUniversityVerificationEmail(email, name, token, universityName) {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const verificationLink = `${baseUrl}/auth/confirmar-universidad?token=${encodeURIComponent(token)}`;
  return sendBrevoEmail({
    to: [{ email, name }],
    templateId: TEMPLATE_IDS.UNIVERSITY_EMAIL_VERIFICATION ?? TEMPLATE_IDS.EMAIL_VERIFICATION,
    params: {
      EMAIL: email,
      NAME: name,
      VERIFICATION_LINK: verificationLink,
      UNIVERSITY_NAME: universityName,
    },
  });
}

/**
 * Send a magic link for the "forgot password" flow.
 *
 * @param {string} email      Recipient email
 * @param {string} name       Recipient display name
 * @param {string} resetLink  Full URL with reset token
 */
export async function sendPasswordResetLink(email, name, resetLink) {
  return sendBrevoEmail({
    to: [{ email, name }],
    templateId: TEMPLATE_IDS.PASSWORD_RESET_LINK,
    params: {
      NAME: name,
      RESET_LINK: resetLink,
    },
  });
}

/**
 * Send confirmation that the user's password was changed.
 *
 * @param {string} email  Recipient email
 * @param {string} name   Recipient display name
 */
export async function sendPasswordChangeConfirmation(email, name) {
  return sendBrevoEmail({
    to: [{ email, name }],
    templateId: TEMPLATE_IDS.PASSWORD_CHANGED,
    params: {
      NAME: name,
    },
  });
}

/**
 * Notify the admin that a new tutor application was submitted.
 * Uses ADMIN_NOTIFICATION_EMAIL env var as recipient.
 *
 * @param {Object} applicant - { name, email }
 * @param {Object} application - { reasonsToTeach, subjects, contactInfo }
 */
export async function sendTutorApplicationNotification(applicant, application) {
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL;
  if (!adminEmail) {
    throw new Error('ADMIN_NOTIFICATION_EMAIL environment variable is not configured');
  }

  return sendBrevoEmail({
    to: [{ email: adminEmail, name: 'Calico Admin' }],
    templateId: TEMPLATE_IDS.TUTOR_APPLICATION_ADMIN,
    params: {
      APPLICANT_NAME: applicant.name,
      APPLICANT_EMAIL: applicant.email,
      REASONS: application.reasonsToTeach,
      SUBJECTS: application.subjects,
      CONTACT_INFO: application.contactInfo,
    },
  });
}

/**
 * Notify a tutor that a new tutoring session request has been submitted.
 *
 * The email contains a direct link to the session detail page where the tutor
 * can review the student's request, download attachments, and accept/reject.
 *
 * Brevo template variables (configure in Brevo dashboard under template ID 8):
 *   {{params.TUTOR_NAME}}       — Tutor's display name
 *   {{params.STUDENT_NAME}}     — Student who requested the session
 *   {{params.COURSE_NAME}}      — Course/subject name
 *   {{params.SESSION_DATE}}     — Formatted date and time of the session
 *   {{params.TOPICS_PREVIEW}}   — First ~150 chars of what the student wants to review
 *   {{params.DETAIL_LINK}}      — Absolute URL to the session detail page
 *   {{params.ATTACHMENT_COUNT}} — Number of files the student attached (0 if none)
 *
 * @param {string} tutorEmail     Tutor's email address
 * @param {string} tutorName      Tutor's display name
 * @param {Object} params
 * @param {string} params.studentName     Student's display name
 * @param {string} params.courseName      Course name
 * @param {string} params.sessionDate     Formatted date string (e.g., "15 de abril, 2026 — 10:00 AM")
 * @param {string} params.topicsToReview  Full text of what the student wants to review (will be truncated)
 * @param {string} params.sessionId       Session UUID for building the detail link
 * @param {number} params.attachmentCount Number of files attached
 */


/**
 * Send session-confirmed email (template 7) to either tutor or student.
 * Same template for both — caller sets RECIPIENT_NAME accordingly.
 */
export async function sendSessionConfirmedEmail(recipientEmail, {
  recipientName,
  tutorName,
  studentName,
  courseName,
  startTime,
  endTime,
  meetLink,
}) {
  return sendBrevoEmail({
    to: [{ email: recipientEmail, name: recipientName }],
    templateId: TEMPLATE_IDS.SESSION_CONFIRMED,
    params: {
      RECIPIENT_NAME: recipientName,
      TUTOR_NAME: tutorName,
      STUDENT_NAME: studentName,
      COURSE_NAME: courseName,
      START_TIME: startTime,
      END_TIME: endTime,
      MEET_LINK: meetLink || '',
    },
  });
}

/**
 * Invite someone to a group tutoring session. The recipient may not have an
 * account, so there is no name: the email is addressed by the inviter's.
 */
export async function sendSessionInvitationEmail(recipientEmail, {
  inviterName,
  courseName,
  tutorName,
  startTime,
  endTime,
  invitationLink,
}) {
  const to = [{ email: recipientEmail }];
  if (Number.isInteger(TEMPLATE_IDS.SESSION_INVITATION)) {
    return sendBrevoEmail({
      to,
      templateId: TEMPLATE_IDS.SESSION_INVITATION,
      params: {
        INVITER_NAME: inviterName,
        COURSE_NAME: courseName,
        TUTOR_NAME: tutorName,
        START_TIME: startTime,
        END_TIME: endTime,
        INVITATION_LINK: invitationLink,
      },
    });
  }
  return sendBrevoEmail({
    to,
    ...sessionInvitationEmail({ inviterName, courseName, tutorName, startTime, endTime, invitationLink }),
  });
}

/**
 * A reschedule by agreement: the proposal (to whoever must answer) and its
 * answer (to whoever proposed). Written in code, no Brevo template:
 * src/lib/emails/session-reschedule.js.
 *
 * @param {string} recipientEmail
 * @param {'requested'|'accepted'|'declined'} kind
 * @param {{ actorName: string, courseName: string, fromTime: string, toTime: string,
 *   message?: string|null, sessionLink: string }} params
 */
export async function sendSessionRescheduleEmail(recipientEmail, kind, params) {
  return sendBrevoEmail({
    to: [{ email: recipientEmail }],
    ...sessionRescheduleEmail(kind, params),
  });
}

const TUTOR_CONFIRMATION_TEMPLATES = {
  request: 'SESSION_TUTOR_REQUEST',
  confirmed: 'SESSION_TUTOR_CONFIRMED',
  declined: 'SESSION_TUTOR_DECLINED',
  timeoutOptions: 'SESSION_TIMEOUT_OPTIONS',
  timeoutNone: 'SESSION_TIMEOUT_NONE',
  timeoutReminder: 'SESSION_TIMEOUT_REMINDER',
};

/** `sessionType` → `SESSION_TYPE`, also inside lists: how Brevo's templates name them. */
function toBrevoParams(params) {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [
    key.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase(),
    Array.isArray(value) ? value.map(toBrevoParams) : value ?? '',
  ]));
}

/**
 * The tutor's confirmation of a paid session: the request (to the tutor) and
 * its answer, or that there was none (to the students).
 *
 * @param {{ email: string, name?: string }} recipient
 * @param {'request'|'confirmed'|'declined'|'timeoutOptions'|'timeoutNone'|'timeoutReminder'} kind
 * @param {object} params see src/lib/emails/tutor-confirmation.js
 */
export async function sendTutorConfirmationEmail(recipient, kind, params) {
  const to = [{ email: recipient.email, ...(recipient.name ? { name: recipient.name } : {}) }];
  const templateId = TEMPLATE_IDS[TUTOR_CONFIRMATION_TEMPLATES[kind]];
  if (Number.isInteger(templateId)) return sendBrevoEmail({ to, templateId, params: toBrevoParams(params) });
  return sendBrevoEmail({ to, ...tutorConfirmationEmail(kind, params) });
}

/**
 * A message in the chat of a session, to whoever is not reading it. Written in
 * code, no Brevo template: src/lib/emails/session-chat.js.
 *
 * @param {string} recipientEmail
 * @param {{ senderName: string, courseName: string, message: string|null, chatLink: string }} params
 *   `message` null = do not show its text (it was flagged).
 */
export async function sendSessionChatEmail(recipientEmail, params) {
  return sendBrevoEmail({
    to: [{ email: recipientEmail }],
    ...sessionChatEmail(params),
  });
}

/**
 * Notify the admin that a tutor has requested approval for new courses.
 * Sent both when a new applicant selects courses and when an existing tutor requests more.
 *
 * Brevo template variables (template ID 10):
 *   {{params.TUTOR_NAME}}         — Tutor display name
 *   {{params.TUTOR_ID}}           — Tutor user ID (for DB lookup)
 *   {{params.TUTOR_EMAIL}}        — Tutor email
 *   {{params.IS_EXISTING_TUTOR}}  — "Sí" or "No"
 *   {{params.COURSES_SUMMARY}}    — Plain-text list: "Cálculo (ID: …, Evidencia: …)\n…"
 *
 * @param {{ id: string, name: string, email: string }} tutor
 * @param {Array<{ courseId: string, courseName: string, workSampleUrl: string|null }>} courseRequests
 * @param {boolean} isExistingTutor
 */
export async function sendCourseRequestNotification(tutor, courseRequests, isExistingTutor = false) {
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL;
  if (!adminEmail) {
    throw new Error('ADMIN_NOTIFICATION_EMAIL environment variable is not configured');
  }

  const coursesSummary = courseRequests
    .map((c) => {
      const evidence = c.workSampleUrl ? `Evidencia: ${c.workSampleUrl}` : 'Sin evidencia adjunta';
      return `• ${c.courseName} (ID: ${c.courseId}) — ${evidence}`;
    })
    .join('\n');

  return sendBrevoEmail({
    to: [{ email: adminEmail, name: 'Calico Admin' }],
    templateId: TEMPLATE_IDS.COURSE_REQUEST_ADMIN,
    params: {
      TUTOR_NAME: tutor.name,
      TUTOR_ID: tutor.id,
      TUTOR_EMAIL: tutor.email,
      IS_EXISTING_TUTOR: isExistingTutor ? 'Sí' : 'No',
      COURSES_SUMMARY: coursesSummary,
    },
  });
}

/**
 * Send cancellation email to student (includes refund method info)
 * @param {string} studentEmail
 * @param {string} studentName
 * @param {Object} session
 * @param {string} reason - Cancellation reason
 * @param {string} refundMethod - 'llave', 'nequi', 'use_future_session'
 * @param {string} refundMethodDetails - Optional details for refund method
 * @param {number|null} [refundAmount] - What goes back, in COP; shown next to the method
 */
export async function sendSessionCancellationToStudent(studentEmail, studentName, session, reason, refundMethod, refundMethodDetails, refundAmount = null) {
  const courseName = session.course?.name || 'N/A';
  const tutorName = session.tutor?.name || 'N/A';
  const startTime = session.startTimestamp;

  // Format dates for Colombian timezone
  const formatDate = (date) => {
    return new Date(date).toLocaleString('es-CO', {
      timeZone: 'America/Bogota',
      dateStyle: 'full',
      timeStyle: 'short',
    });
  };

  // Format refund method for display
  let refundMethodDisplay = refundMethod;
  if (refundMethod === 'llave') refundMethodDisplay = 'Llave (Bre-B)';
  else if (refundMethod === 'nequi') refundMethodDisplay = 'Nequi';
  else if (refundMethod === 'use_future_session') refundMethodDisplay = 'Crédito para futuras sesiones';
  if (refundMethodDisplay && refundAmount != null) refundMethodDisplay += ` · $${refundAmount.toLocaleString('es-CO')}`;

  return sendBrevoEmail({
    to: [{ email: studentEmail, name: studentName }],
    templateId: TEMPLATE_IDS.SESSION_CANCELLED,
    params: {
      RECIPIENT_NAME: studentName,
      TUTOR_NAME: tutorName,
      STUDENT_NAME: studentName,
      COURSE_NAME: courseName,
      START_TIME: formatDate(startTime),
      CANCELLATION_REASON: reason,
      REFUND_METHOD: refundMethodDisplay,
    },
  });
}

/**
 * Send cancellation email to tutor (includes reason, no refund details)
 * @param {string} tutorEmail
 * @param {string} tutorName
 * @param {Object} session
 * @param {string} reason - Cancellation reason
 */
export async function sendSessionCancellationToTutor(tutorEmail, tutorName, session, reason) {
  const courseName = session.course?.name || 'N/A';
  const studentNames = session.participants.map(p => p.student?.name).filter(Boolean).join(', ') || 'N/A';
  const startTime = session.startTimestamp;

  // Format dates for Colombian timezone
  const formatDate = (date) => {
    return new Date(date).toLocaleString('es-CO', {
      timeZone: 'America/Bogota',
      dateStyle: 'full',
      timeStyle: 'short',
    });
  };

  return sendBrevoEmail({
    to: [{ email: tutorEmail, name: tutorName }],
    templateId: TEMPLATE_IDS.SESSION_CANCELLED,
    params: {
      RECIPIENT_NAME: tutorName,
      TUTOR_NAME: tutorName,
      STUDENT_NAME: studentNames,
      COURSE_NAME: courseName,
      START_TIME: formatDate(startTime),
      CANCELLATION_REASON: reason,
    },
  });
}

/**
 * Send cancellation email to Calico admin (full details with payment and refund method info)
 * @param {Object} session
 * @param {string} reason - Cancellation reason
 * @param {Object} payment - Payment object
 * @param {number} originalAmount - Original payment amount in COP
 * @param {string} refundMethod - 'llave', 'nequi', 'use_future_session'
 * @param {string} refundMethodDetails - Optional details for refund method
 * @param {number|null} [refundAmount] - What to give back, in COP
 */
export async function sendSessionCancellationToAdmin(session, reason, payment, originalAmount, refundMethod, refundMethodDetails, refundAmount = null) {
  const courseName = session.course?.name || 'N/A';
  const tutorName = session.tutor?.name || 'N/A';
  const studentNames = session.participants.map(p => p.student?.name).filter(Boolean).join(', ') || 'N/A';
  const startTime = session.startTimestamp;
  const adminEmail = 'calico.tutorias@gmail.com';
  const paymentRef = payment?.id || session.id || 'N/A';

  // Format dates for Colombian timezone
  const formatDate = (date) => {
    return new Date(date).toLocaleString('es-CO', {
      timeZone: 'America/Bogota',
      dateStyle: 'full',
      timeStyle: 'short',
    });
  };

  // Format refund method for display with details
  let refundMethodDisplay = refundMethod;
  if (refundMethod === 'llave') refundMethodDisplay = `Llave (${refundMethodDetails || 'N/A'})`;
  else if (refundMethod === 'nequi') refundMethodDisplay = `Nequi (${refundMethodDetails || 'N/A'})`;
  else if (refundMethod === 'use_future_session') refundMethodDisplay = 'Crédito para futuras sesiones';
  if (refundAmount != null) {
    refundMethodDisplay = refundAmount > 0
      ? [refundMethodDisplay, `devolver $${refundAmount.toLocaleString('es-CO')}`].filter(Boolean).join(' · ')
      : 'Nada por devolver';
  }

  return sendBrevoEmail({
    to: [{ email: adminEmail, name: 'Calico Admin' }],
    templateId: TEMPLATE_IDS.SESSION_CANCELLED_ADMIN,
    params: {
      TUTOR_NAME: tutorName,
      STUDENT_NAME: studentNames,
      COURSE_NAME: courseName,
      START_TIME: formatDate(startTime),
      CANCELLATION_REASON: reason,
      REFUND_METHOD: refundMethodDisplay,
      ORIGINAL_AMOUNT: `$${originalAmount.toLocaleString('es-CO')}`,
      PAYMENT_REFERENCE: paymentRef.toString(),
      SESSION_ID: session.id,
    },
  });
}

// ─── Admin → Tutor lifecycle notifications ────────────────────────────

/**
 * Notify a tutor that their application was approved.
 * @param {{email: string, name: string}} tutor
 * @param {{approved: string[], rejected: string[]}} courses  Course names.
 */
export async function sendTutorApplicationApproved(tutor, courses) {
  return sendBrevoEmail({
    to: [{ email: tutor.email, name: tutor.name }],
    templateId: TEMPLATE_IDS.TUTOR_APPLICATION_APPROVED,
    params: {
      TUTOR_NAME: tutor.name,
      APPROVED_COURSES_LIST: (courses.approved || []).join(', ') || '—',
      REJECTED_COURSES_LIST: (courses.rejected || []).join(', ') || '',
      NEXT_STEPS_LINK: `${process.env.NEXT_PUBLIC_APP_URL || ''}/tutor/inicio`,
    },
  });
}

/**
 * Notify a tutor that their application was rejected.
 * @param {{email: string, name: string}} tutor
 * @param {string} reason
 */
export async function sendTutorApplicationRejected(tutor, reason) {
  return sendBrevoEmail({
    to: [{ email: tutor.email, name: tutor.name }],
    templateId: TEMPLATE_IDS.TUTOR_APPLICATION_REJECTED,
    params: {
      TUTOR_NAME: tutor.name,
      REJECTION_REASON: reason || 'Sin razón especificada.',
      REAPPLY_LINK: `${process.env.NEXT_PUBLIC_APP_URL || ''}/home/apply-tutor`,
    },
  });
}

/**
 * Notify a tutor that they have been suspended.
 * @param {{email: string, name: string}} tutor
 * @param {string} reason
 */
export async function sendTutorSuspended(tutor, reason) {
  return sendBrevoEmail({
    to: [{ email: tutor.email, name: tutor.name }],
    templateId: TEMPLATE_IDS.TUTOR_SUSPENDED,
    params: {
      TUTOR_NAME: tutor.name,
      SUSPENSION_REASON: reason || 'Sin razón especificada.',
      CONTACT_EMAIL: process.env.SUPPORT_EMAIL || 'calico-tutorias@gmail.com',
    },
  });
}

/**
 * Notify a student that a previously unavailable course now has bookable tutor availability.
 * @param {string} studentEmail
 * @param {{ studentName?: string, courseName: string, courseCode?: string, courseId: string }} params
 */
export async function sendCourseAvailableNotificationEmail(studentEmail, {
  studentName,
  courseName,
  courseCode,
  courseId,
}) {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000';
  const courseLink = `${baseUrl}/home/buscar-tutores?courseId=${encodeURIComponent(courseId)}`;

  return sendBrevoEmail({
    to: [{ email: studentEmail, name: studentName || studentEmail }],
    templateId: TEMPLATE_IDS.COURSE_AVAILABLE_NOTIFY,
    params: {
      STUDENT_NAME: studentName || 'Hola',
      COURSE_NAME: courseName,
      COURSE_CODE: courseCode || '',
      COURSE_LINK: courseLink,
    },
  });
}

/**
 * ¿Está configurada la plantilla del recordatorio de horario? El admin la
 * necesita antes de intentar un envío masivo; así el endpoint puede responder
 * con un mensaje claro en vez de N fallos idénticos.
 */
export function isTutorAvailabilityReminderConfigured() {
  return Number.isInteger(TEMPLATE_IDS.TUTOR_AVAILABILITY_REMINDER);
}

/**
 * Recordatorio a un tutor aprobado que NO aparece en la lista de tutores
 * porque no llega al mínimo de horas libres publicadas. Lo dispara un admin
 * desde el panel.
 *
 * @param {{ email: string, name?: string }} tutor
 * @param {{ thresholdHours: number, windowDays: number, freeHours?: number, minListingHours: number }} availability
 */
export async function sendTutorAvailabilityReminder(
  tutor,
  { thresholdHours, windowDays, freeHours = 0, minListingHours },
) {
  if (!isTutorAvailabilityReminderConfigured()) {
    const err = new Error('La plantilla de Brevo del recordatorio de horario no está configurada (TEMPLATE_IDS.TUTOR_AVAILABILITY_REMINDER).');
    err.code = 'EMAIL_TEMPLATE_NOT_CONFIGURED';
    throw err;
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000';

  return sendBrevoEmail({
    to: [{ email: tutor.email, name: tutor.name || tutor.email }],
    templateId: TEMPLATE_IDS.TUTOR_AVAILABILITY_REMINDER,
    params: {
      TUTOR_NAME: tutor.name || 'Hola',
      AVAILABILITY_LINK: `${baseUrl}/tutor/disponibilidad`,
      THRESHOLD_HOURS: String(thresholdHours),
      WINDOW_DAYS: String(windowDays),
      FREE_HOURS: String(Math.round(Number(freeHours) * 10) / 10),
      MIN_LISTING_HOURS: String(minListingHours),
      CONTACT_EMAIL: process.env.SUPPORT_EMAIL || 'calico-tutorias@gmail.com',
    },
  });
}

/** ¿Está configurada la plantilla del aviso "pide esta materia"? */
export function isTutorCourseRecruitConfigured() {
  return Number.isInteger(TEMPLATE_IDS.TUTOR_COURSE_RECRUIT);
}

/**
 * Aviso a un tutor de la carrera: hay estudiantes esperando una materia que
 * nadie ofrece y él todavía no tiene. El enlace abre "Mis materias" con la
 * materia ya elegida para pedirla.
 *
 * @param {{ email: string, name?: string }} tutor
 * @param {{ courseId: string, courseCode: string, courseName: string, waiting: number }} course
 */
export async function sendTutorCourseRecruit(tutor, { courseId, courseCode, courseName, waiting }) {
  if (!isTutorCourseRecruitConfigured()) {
    const err = new Error('La plantilla de Brevo del aviso de materias no está configurada (TEMPLATE_IDS.TUTOR_COURSE_RECRUIT).');
    err.code = 'EMAIL_TEMPLATE_NOT_CONFIGURED';
    throw err;
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000';

  return sendBrevoEmail({
    to: [{ email: tutor.email, name: tutor.name || tutor.email }],
    templateId: TEMPLATE_IDS.TUTOR_COURSE_RECRUIT,
    params: {
      TUTOR_NAME: tutor.name || 'Hola',
      COURSE_NAME: courseName,
      COURSE_CODE: courseCode,
      WAITING: String(waiting),
      REQUEST_LINK: `${baseUrl}/tutor/materias?pedir=${encodeURIComponent(courseId)}`,
      CONTACT_EMAIL: process.env.SUPPORT_EMAIL || 'calico-tutorias@gmail.com',
    },
  });
}

/** @returns {Promise<object|null>} null when its Brevo template is not configured. */
export async function sendPackageExpiring(student, { hoursLeft, courseName, tutorName, lastDay, bookLink }) {
  if (!Number.isInteger(TEMPLATE_IDS.PACKAGE_EXPIRING)) return null;
  return sendBrevoEmail({
    to: [{ email: student.email, name: student.name || student.email }],
    templateId: TEMPLATE_IDS.PACKAGE_EXPIRING,
    params: {
      STUDENT_NAME: student.name || 'Hola',
      HOURS_LEFT: String(hoursLeft),
      COURSE_NAME: courseName,
      TUTOR_NAME: tutorName,
      LAST_DAY: new Date(lastDay).toLocaleDateString('es-CO', { dateStyle: 'long', timeZone: 'America/Bogota' }),
      BOOK_LINK: bookLink,
      CONTACT_EMAIL: process.env.SUPPORT_EMAIL || 'calico-tutorias@gmail.com',
    },
  });
}

export const EVENT_EMAIL = Object.freeze({
  REGISTRATION_CONFIRMED: 'EVENT_REGISTRATION_CONFIRMED',
  REMINDER: 'EVENT_REMINDER',
  CANCELED: 'EVENT_CANCELED',
  SURVEY_REMINDER: 'EVENT_SURVEY_REMINDER',
  DETAILS_UPDATED: 'EVENT_DETAILS_UPDATED',
});

export function isEventEmailConfigured(key) {
  return Number.isInteger(TEMPLATE_IDS[key]);
}

export async function sendEventEmail(key, { to, params, attachment }) {
  if (!isEventEmailConfigured(key)) {
    const err = new Error(`La plantilla de Brevo ${key} no está configurada (TEMPLATE_IDS.${key} en email.service.js).`);
    err.code = 'EMAIL_TEMPLATE_NOT_CONFIGURED';
    throw err;
  }
  return sendBrevoEmail({
    to: [{ email: to.email, name: to.name || to.email }],
    templateId: TEMPLATE_IDS[key],
    params,
    attachment,
  });
}

/** Test-only: lets unit tests exercise a configured template without editing the map. */
export function __setTemplateIdForTests(key, id) {
  if (process.env.NODE_ENV !== 'test') throw new Error('test only');
  TEMPLATE_IDS[key] = id;
}

export default {
  sendVerificationEmail,
  sendPasswordResetLink,
  sendPasswordChangeConfirmation,
  sendTutorApplicationNotification,
  sendSessionConfirmedEmail,
  sendTutorConfirmationEmail,
  sendCourseRequestNotification,
  sendSessionCancellationToStudent,
  sendSessionCancellationToTutor,
  sendSessionCancellationToAdmin,
  sendTutorApplicationApproved,
  sendTutorApplicationRejected,
  sendTutorSuspended,
  sendCourseAvailableNotificationEmail,
  sendTutorAvailabilityReminder,
  isTutorAvailabilityReminderConfigured,
  EVENT_EMAIL,
  isEventEmailConfigured,
  sendEventEmail,
};
