/**
 * Asks the tutor to confirm a paid session: the email with Confirmar / Denegar
 * and the in-app notice. Every way of booking goes through here (Wompi, a 100 %
 * coupon, a group, a prepaid package, booking a declined one again, a change of
 * tutor by Calico). The answer is in tutor-confirmation.service.
 *
 * The tutor has until `sessions.tutor_response_deadline`, and the email says so.
 * What follows if they do not answer is in tutor-timeout.service.
 */

import * as emailService from './email.service';
import * as notificationService from './notification.service';
import { signSessionResponseToken } from '../auth/session-response-token';
import { durationText } from '../sessions/response-window';
import { isGroupSession } from '@/shared/sessions/group-session';

const TIME_ZONE = 'America/Bogota';

export const appUrl = (path) => `${(process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '')}${path}`;

/** The facts of a session as the emails of the confirmation show them. */
export function sessionEmailFacts(session) {
  const start = new Date(session.startTimestamp);
  const clock = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE });
  return {
    sessionType: isGroupSession(session) ? `Grupal, hasta ${session.maxCapacity} personas` : 'Individual',
    courseName: session.course?.name || 'Tutoría',
    date: new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TIME_ZONE }).format(start),
    time: `${clock.format(start)} – ${clock.format(new Date(session.endTimestamp))}`,
    modality: session.locationType === 'Virtual' ? 'Virtual' : 'Presencial',
  };
}

/** "miércoles, 10 de febrero, 4:30 p. m." */
export const limitText = (date) => new Intl.DateTimeFormat('es-CO', {
  weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE,
}).format(new Date(date));

/**
 * The email's links. Opening one only shows the session: the answer is a second
 * press on that page, so a mail client that visits the links changes nothing.
 */
export function tutorResponseLinks({ id, tutorId, expiresAt }) {
  const token = signSessionResponseToken({ sessionId: id, tutorId, expiresAt });
  const base = appUrl(`/responder-tutoria/${encodeURIComponent(token)}`);
  return { confirmLink: `${base}?respuesta=confirmar`, declineLink: `${base}?respuesta=denegar` };
}

/**
 * Only the email, for who sends the in-app notice on their own. Rejects when Brevo fails.
 * @param {object} session with `course` and the times of its request (confirmationWindow)
 * @param {{ tutor: object, student: object }} people
 */
export async function emailTutorRequest(session, { tutor, student }) {
  const studentName = student?.name || 'Un estudiante';
  const deadline = session.tutorResponseDeadline;
  return emailService.sendTutorConfirmationEmail({ email: tutor.email, name: tutor.name }, 'request', {
    recipientName: tutor.name || 'tutor',
    tutorName: tutor.name || '',
    studentName,
    ...sessionEmailFacts(session),
    topics: session.topicsToReview || '',
    timeToAnswer: deadline ? durationText(new Date(deadline) - new Date(session.confirmationRequestedAt)) : '',
    respondBy: deadline ? limitText(deadline) : '',
    ...tutorResponseLinks({ id: session.id, tutorId: tutor.id, expiresAt: deadline ?? session.startTimestamp }),
  });
}

/**
 * Best effort: the booking is already paid and written, so a failure is logged
 * and the tutor still finds the session in the app.
 * @param {object} session with `course` and `tutor`
 * @param {object|undefined} student who booked
 */
export async function requestTutorConfirmation(session, student) {
  const { tutor } = session;
  await Promise.all([
    tutor?.email
      ? emailTutorRequest(session, { tutor, student })
        .catch((err) => console.error('[tutor-confirmation] Request email failed', { sessionId: session.id, err: err?.message }))
      : null,
    notificationService.notifyPendingSessionRequest(session, student?.name || 'Un estudiante'),
  ]);
}
