/**
 * What leaves the server about the people of a session.
 *
 * Tutor and students talk through the session's chat: neither gets the
 * other's email, on screen or in the response. The server keeps reading it to
 * send emails and Calendar invites, so this runs last, on the way out.
 */

function withoutEmail(person) {
  const shown = { ...person };
  delete shown.email;
  return shown;
}

/**
 * The session with every email removed but the caller's own.
 * Apply to every session a tutor or a student receives; admins keep them.
 */
export function hideOtherEmails(session, callerId) {
  if (!session) return session;
  const { tutor, participants } = session;
  return {
    ...session,
    ...(tutor && session.tutorId !== callerId ? { tutor: withoutEmail(tutor) } : {}),
    ...(participants ? {
      participants: participants.map((p) => (
        p.student && p.studentId !== callerId ? { ...p, student: withoutEmail(p.student) } : p
      )),
    } : {}),
  };
}

/** The same for one payment, which carries its student and its tutor. */
export function hidePaymentEmails(payment, callerId) {
  return {
    ...payment,
    ...(payment.student && payment.studentId !== callerId ? { student: withoutEmail(payment.student) } : {}),
    ...(payment.tutor && payment.tutorId !== callerId ? { tutor: withoutEmail(payment.tutor) } : {}),
  };
}
