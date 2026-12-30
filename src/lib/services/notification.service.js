/**
 * Notification Service
 * Business logic for in-app notifications.
 *
 * All notification creation flows go through `notify()`, which is fire-and-forget:
 * a failed notification must never break the main business operation.
 */

import * as notificationRepo from '../repositories/notification.repository';

// ─── Core CRUD ────────────────────────────────────────────────────────

export async function getUserNotifications(userId, { limit = 50, unreadOnly = false } = {}) {
  return notificationRepo.findByUserId(userId, { limit, unreadOnly });
}

export async function markAsRead(notificationId, userId) {
  const notification = await notificationRepo.findById(notificationId);
  if (!notification || notification.userId !== userId) {
    const err = new Error('Notification not found');
    err.code = 'NOT_FOUND';
    throw err;
  }
  return notificationRepo.markAsRead(notificationId);
}

export async function markAllAsRead(userId) {
  return notificationRepo.markAllAsRead(userId);
}

export async function deleteNotification(notificationId, userId) {
  const notification = await notificationRepo.findById(notificationId);
  if (!notification || notification.userId !== userId) {
    const err = new Error('Notification not found');
    err.code = 'NOT_FOUND';
    throw err;
  }
  return notificationRepo.deleteById(notificationId);
}

export async function getUnreadCount(userId) {
  return notificationRepo.countUnread(userId);
}

// ─── Fire-and-forget helper ───────────────────────────────────────────

/**
 * Create a notification without throwing.
 * Logs errors instead of propagating — notifications are non-critical.
 */
async function notify(data) {
  try {
    return await notificationRepo.create(data);
  } catch (err) {
    console.error(`[Notification] Failed to create (type=${data.type}, userId=${data.userId}):`, err.message);
    return null;
  }
}

// ─── Session lifecycle events ─────────────────────────────────────────

/** Tutor receives: new pending session request (after student pays) */
export async function notifyPendingSessionRequest(session, studentName) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId: session.tutorId,
    type: 'pending_session_request',
    message: `${studentName} pagó una tutoría de ${courseName} contigo. Confirma si puedes darla.`,
    sessionId: session.id,
    metadata: { studentName, courseName },
  });
}

/** Tutor receives: a paid session was auto-scheduled and is now on their calendar */
export async function notifySessionConfirmedToTutor(session, studentName) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId: session.tutorId,
    type: 'session_confirmed',
    message: `Tutoría programada: ${studentName} agendó una tutoría de ${courseName}.`,
    sessionId: session.id,
    metadata: { studentName, courseName },
  });
}

/** Student receives: tutor accepted their session */
export async function notifySessionAccepted(session, tutorName) {
  const courseName = session.course?.name || 'Tutoría';
  const participants = session.participants || [];
  const promises = participants.map((p) =>
    notify({
      userId: p.studentId,
      type: 'session_accepted',
      message: `${tutorName} aceptó tu tutoría de ${courseName}.`,
      sessionId: session.id,
      metadata: { tutorName, courseName },
    }),
  );
  return Promise.all(promises);
}

/**
 * Rows for what each student hears when the tutor answers their paid booking.
 * They are written in the same transaction as the answer (session.repository →
 * answerPending), so an answered session always has its notice.
 *
 * @param {object} session with `course` and `participants`
 * @param {object} args
 * @param {boolean} args.confirmed
 * @param {string} args.tutorName
 * @param {string|null} args.organizerId who booked: the only one who can book it again
 * @returns {Array<object>}
 */
export function tutorAnswerNotifications(session, { confirmed, tutorName, organizerId }) {
  const courseName = session.course?.name || 'Tutoría';
  return (session.participants || []).map(({ studentId }) => {
    const canRebook = studentId === organizerId;
    const declined = canRebook
      ? `${tutorName} no puede darte la tutoría de ${courseName}. Reagéndala: elige otro tutor u otro horario.`
      : `${tutorName} no puede dar la tutoría de ${courseName}. Quien la agendó puede reagendarla.`;
    return {
      userId: studentId,
      type: confirmed ? 'session_accepted' : 'session_rejected',
      message: confirmed ? `Tu tutoría de ${courseName} con ${tutorName} está agendada y confirmada.` : declined,
      sessionId: session.id,
      metadata: {
        tutorName, courseName, startTimestamp: new Date(session.startTimestamp).toISOString(), ...(confirmed ? {} : { canRebook }),
      },
    };
  });
}

/**
 * Rows for what each student hears when the tutor did not answer in time. They
 * are written with the claim of the notice (session.repository →
 * claimTimeoutNotice), so nobody hears it twice.
 *
 * @param {object} session with `course`, `tutor` and `participants`
 * @param {{ organizerId: string|null, alternatives: number, until: Date|null }} args
 *   `alternatives`: tutors who can at the same time; `until`: the limit told to take it.
 */
export function tutorTimeoutNotifications(session, { organizerId, alternatives, until }) {
  const courseName = session.course?.name || 'Tutoría';
  const tutorName = session.tutor?.name || 'Tu tutor';
  return (session.participants || []).map(({ studentId }) => {
    const canRebook = studentId === organizerId;
    const next = alternatives > 0
      ? 'Reagéndala: hay otros tutores a la misma hora.'
      : 'Reagéndala en otro horario o escríbele a Calico.';
    return {
      userId: studentId,
      type: 'session_tutor_timeout',
      message: `${tutorName} no respondió a tiempo tu tutoría de ${courseName}. ${canRebook ? next : 'Quien la agendó puede reagendarla.'}`,
      sessionId: session.id,
      metadata: {
        tutorName, courseName, startTimestamp: new Date(session.startTimestamp).toISOString(), canRebook, alternatives,
        until: until?.toISOString() ?? null,
      },
    };
  });
}

/** The guests of a group receive: whoever booked chose a new time for a declined session. */
export async function notifySessionRebooked(session, organizerId) {
  const courseName = session.course?.name || 'Tutoría';
  const tutorName = session.tutor?.name || 'un tutor';
  return Promise.all((session.participants || []).filter((p) => p.studentId !== organizerId).map((p) => notify({
    userId: p.studentId,
    type: 'session_rebooked',
    message: `La tutoría de ${courseName} se reagendó con ${tutorName}. Falta que el tutor la confirme.`,
    sessionId: session.id,
    metadata: { courseName, tutorName, startTimestamp: new Date(session.startTimestamp).toISOString() },
  })));
}

/** Other party receives: session was cancelled */
/** Added to a cancellation or a no-show of a session booked on a prepaid package. */
const HOURS_RETURNED = ' Las horas volvieron a tu paquete: ya puedes agendar otra.';

/**
 * @param {{ tutorShare?: number }} [options] pesos the tutor gets because the
 *   student canceled at the last hour (0: nothing); only the tutor hears it.
 */
export async function notifySessionCancelled(session, cancelledByUserId, { tutorShare = 0, hoursReturned = false } = {}) {
  const courseName = session.course?.name || 'Tutoría';
  const promises = [];

  // If a student cancelled → notify the tutor, and the rest of the group (in a
  // group session only whoever booked can cancel; the guests must hear it).
  if (cancelledByUserId !== session.tutorId) {
    const student = session.participants?.find((p) => p.studentId === cancelledByUserId);
    const studentName = student?.student?.name || 'Un estudiante';
    const others = (session.participants || [])
      .map((p) => p.studentId)
      .filter((id) => id !== cancelledByUserId);
    for (const userId of [session.tutorId, ...others]) {
      promises.push(
        notify({
          userId,
          type: 'session_cancelled',
          message: userId === session.tutorId && tutorShare > 0
            ? `${studentName} canceló la tutoría de ${courseName} con menos de 1 hora. Te corresponden $${tutorShare.toLocaleString('es-CO')}.`
            : `${studentName} canceló la tutoría de ${courseName}.`,
          sessionId: session.id,
          metadata: { cancelledBy: 'student', courseName, ...(userId === session.tutorId && tutorShare > 0 ? { tutorShare } : {}) },
        }),
      );
    }
  }

  // If tutor cancelled → notify all students
  if (cancelledByUserId === session.tutorId) {
    const tutorName = session.tutor?.name || 'Tu tutor';
    for (const p of session.participants || []) {
      promises.push(
        notify({
          userId: p.studentId,
          type: 'session_cancelled',
          message: `${tutorName} canceló la tutoría de ${courseName}.${hoursReturned ? HOURS_RETURNED : ''}`,
          sessionId: session.id,
          metadata: { cancelledBy: 'tutor', tutorName, courseName },
        }),
      );
    }
  }

  return Promise.all(promises);
}

/**
 * Calico (an admin) canceled the session: every student is told, and the tutor
 * too unless `includeTutor` is false (they were suspended and hear it that way).
 * With `requestedBy: 'tutor'` the tutor asked for it (plan F9.1): the students
 * hear that the tutor canceled, the tutor that Calico did it as they asked.
 */
export async function notifySessionCancelledByCalico(session, { includeTutor = true, requestedBy = 'calico', hoursReturned = false } = {}) {
  const courseName = session.course?.name || 'Tutoría';
  const byTutor = requestedBy === 'tutor';
  const tutorName = session.tutor?.name || 'Tu tutor';
  const metadata = { cancelledBy: 'calico', courseName };
  const promises = [];
  if (includeTutor) {
    promises.push(notify({
      userId: session.tutorId ?? session.tutor?.id,
      type: 'session_cancelled',
      message: byTutor
        ? `Calico canceló la tutoría de ${courseName}, como lo pediste. Ya no está en tu agenda.`
        : `Calico canceló la tutoría de ${courseName}. Ya no está en tu agenda.`,
      sessionId: session.id,
      metadata: byTutor ? { ...metadata, requestedBy: 'tutor' } : metadata,
    }));
  }
  for (const p of session.participants || []) {
    promises.push(
      notify({
        userId: p.student?.id ?? p.studentId,
        type: 'session_cancelled',
        message: `${byTutor ? tutorName : 'Calico'} canceló tu tutoría de ${courseName}.${hoursReturned ? HOURS_RETURNED : ''}`,
        sessionId: session.id,
        metadata: byTutor ? { cancelledBy: 'tutor', tutorName, courseName } : metadata,
      }),
    );
  }
  return Promise.all(promises);
}

/** Types of the "No llegó" flow (plan F7-A); the dropdown labels them. */
export const NO_SHOW_TYPES = Object.freeze({ REPORTED: 'no_show_reported', DECIDED: 'no_show_decided' });

/** Whoever was reported as missing hears it at once, so they can write to Calico. */
export async function notifyNoShowReported({ session, userId, absentParty }) {
  const courseName = session.course?.name || 'Tutoría';
  const who = absentParty === 'Tutor' ? 'El estudiante' : 'Tu tutor';
  return notify({
    userId,
    type: NO_SHOW_TYPES.REPORTED,
    message: `${who} reportó que no llegaste a la tutoría de ${courseName}. Calico lo va a revisar; si no fue así, escríbenos.`,
    sessionId: session.id,
    metadata: { courseName, absentParty },
  });
}

// [tutor, student] when the session was booked on a prepaid package: the hour
// is what moves, not the money.
const PACKAGE_NO_SHOW = {
  studentAbsent: (course) => [
    `Confirmamos que nadie llegó a tu tutoría de ${course}. Era de un paquete de horas: la cobras completa.`,
    `Confirmamos que no llegaste a tu tutoría de ${course}: esa hora de tu paquete cuenta como usada. Si quieres que analicemos tu caso, escríbenos.`,
  ],
  tutorRefund: (course) => [
    `Confirmamos que no llegaste a la tutoría de ${course}: se canceló y no genera pago.`,
    `Confirmamos que tu tutor no llegó a la tutoría de ${course}.${HOURS_RETURNED}`,
  ],
};

/** An admin decided: tutor and student who booked learn what happens now. */
export async function notifyNoShowDecided({ session, organizerId, outcome, startTimestamp = null, fromPackage = false }) {
  const courseName = session.course?.name || 'Tutoría';
  const when = startTimestamp
    ? new Date(startTimestamp).toLocaleString('es-CO', {
      weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota',
    })
    : '';
  const [toTutor, toStudent] = (fromPackage && PACKAGE_NO_SHOW[outcome]?.(courseName)) || {
    studentAbsent: [
      `Confirmamos que nadie llegó a tu tutoría de ${courseName}. Recibes la mitad de lo que queda después de la pasarela de pagos.`,
      `Confirmamos que no llegaste a tu tutoría de ${courseName}, así que no hay devolución. Si quieres que analicemos tu caso, escríbenos.`,
    ],
    tutorRefund: [
      `Confirmamos que no llegaste a la tutoría de ${courseName}: se canceló y no genera pago. En tu siguiente tutoría, y solo en esa, la comisión de Calico será del 30 %.`,
      `Confirmamos que tu tutor no llegó a la tutoría de ${courseName}. Si la pagaste, elige en tu historial cómo quieres la devolución.`,
    ],
    tutorReschedule: [
      `Confirmamos que no llegaste a la tutoría de ${courseName}: quedó para el ${when}.`,
      `Tu tutoría de ${courseName} quedó para el ${when}, sin costo adicional.`,
    ],
    dismiss: [
      `Revisamos el reporte de la tutoría de ${courseName}: la contamos como dictada.`,
      `Revisamos el reporte de tu tutoría de ${courseName}: la contamos como dictada. Si quieres que analicemos tu caso, escríbenos.`,
    ],
  }[outcome];
  return Promise.all([[session.tutorId, toTutor], [organizerId, toStudent]].filter(([id]) => id).map(([userId, message]) => notify({
    userId, type: NO_SHOW_TYPES.DECIDED, message, sessionId: session.id, metadata: { courseName, outcome },
  })));
}

/**
 * Calico moved a session to another tutor: the new tutor gets it as a
 * scheduled session, the previous tutor learns it is no longer theirs and the
 * students learn who will give it. Messages are stored in Spanish like the
 * rest; the dropdown labels the type.
 */
export async function notifySessionReassigned({ session, fromTutorId, toTutor, studentName }) {
  // Still unconfirmed: the new tutor is asked like the first one was.
  const pending = session.status === 'Pending';
  const courseName = session.course?.name || 'Tutoría';
  const toTutorName = toTutor?.name || 'otro tutor';
  const metadata = { courseName, toTutorName, awaitingTutor: pending };
  const promises = [
    pending ? notifyPendingSessionRequest({ ...session, tutorId: toTutor.id }, studentName || 'Un estudiante') : notify({
      userId: toTutor.id,
      type: 'session_confirmed',
      message: `Calico te asignó una tutoría de ${courseName} con ${studentName || 'un estudiante'}.`,
      sessionId: session.id,
      metadata: { studentName, courseName },
    }),
    notify({
      userId: fromTutorId,
      type: 'session_reassigned',
      message: `Calico reasignó tu tutoría de ${courseName} a otro tutor. Ya no está en tu agenda.`,
      sessionId: session.id,
      metadata,
    }),
  ];
  for (const p of session.participants || []) {
    promises.push(
      notify({
        userId: p.student?.id ?? p.studentId,
        type: 'session_reassigned',
        message: pending
          ? `Tu tutoría de ${courseName} ahora sería con ${toTutorName}. Falta que la confirme: te avisamos.`
          : `Tu tutoría de ${courseName} ahora la dará ${toTutorName}. El enlace de la reunión no cambia.`,
        sessionId: session.id,
        metadata,
      }),
    );
  }
  return Promise.all(promises);
}

/** Students receive: review reminder when session is completed */
export async function notifySessionCompleted(session, tutorName) {
  const courseName = session.course?.name || 'Tutoría';
  const participants = session.participants || [];
  const promises = participants.map((p) =>
    notify({
      userId: p.studentId,
      type: 'review_reminder',
      message: `Tu tutoría de ${courseName} con ${tutorName} fue completada. ¡Déjale una calificación!`,
      sessionId: session.id,
      metadata: { tutorName, courseName },
    }),
  );
  return Promise.all(promises);
}

/** Tutor receives: new student joined their group session */
export async function notifyStudentJoinedGroup(session, studentName) {
  const courseName = session.course?.name || 'Tutoría grupal';
  return notify({
    userId: session.tutorId,
    type: 'student_joined_group',
    message: `${studentName} se unió a tu sesión grupal de ${courseName}.`,
    sessionId: session.id,
    metadata: { studentName, courseName },
  });
}

// ─── Group session invitations ────────────────────────────────────────

/** Invited user (already has an account) receives: someone invited them to a group session */
export async function notifySessionInvitation(userId, { session, inviterName, invitationId }) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId,
    type: 'session_invitation',
    message: `${inviterName} te invitó a una tutoría grupal de ${courseName}. Acepta para que quede en tu calendario.`,
    // No sessionId on purpose: the invited user is not in the session yet and
    // must not open its detail. The link is the invitation.
    metadata: { invitationId, inviterName, courseName },
  });
}

/** Organiser receives: a guest accepted (or declined) their invitation */
export async function notifyInvitationAnswered(organizerId, { session, guestName, accepted }) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId: organizerId,
    type: accepted ? 'session_invitation_accepted' : 'session_invitation_declined',
    message: accepted
      ? `${guestName} aceptó tu invitación a la tutoría de ${courseName}.`
      : `${guestName} no aceptó tu invitación a la tutoría de ${courseName}. Puedes invitar a alguien más.`,
    sessionId: session.id,
    metadata: { guestName, courseName },
  });
}

/** Organiser and tutor receive: a guest left the group session */
export async function notifyGuestLeftGroup(session, { guestName, organizerId }) {
  const courseName = session.course?.name || 'Tutoría';
  const recipients = [...new Set([organizerId, session.tutorId].filter(Boolean))];
  return Promise.all(recipients.map((userId) =>
    notify({
      userId,
      type: 'student_left_group',
      message: `${guestName} salió de la tutoría grupal de ${courseName}.`,
      sessionId: session.id,
      metadata: { guestName, courseName },
    }),
  ));
}

// ─── Reschedule by agreement ──────────────────────────────────────────

/** Bogotá wall clock for a notification body, e.g. "jue, 3 dic, 4:00 p. m." */
function shortWhen(date) {
  return new Intl.DateTimeFormat('es-CO', {
    weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota',
  }).format(new Date(date));
}

/** Whoever must answer receives: the other side proposes a new time */
export async function notifyRescheduleRequested(userId, { session, request, actorName }) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId,
    type: 'reschedule_requested',
    message: `${actorName} te propone mover la tutoría de ${courseName} al ${shortWhen(request.toStart)}. Acepta o rechaza el cambio.`,
    sessionId: session.id,
    metadata: { requestId: request.id, actorName, courseName, toStart: new Date(request.toStart).toISOString() },
  });
}

/** Whoever proposed receives: the answer to their proposal */
export async function notifyRescheduleAnswered(userId, { session, request, actorName, accepted }) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId,
    type: accepted ? 'reschedule_accepted' : 'reschedule_declined',
    message: accepted
      ? `${actorName} aceptó el cambio: tu tutoría de ${courseName} ahora es el ${shortWhen(request.toStart)}.`
      : `${actorName} no aceptó el cambio de horario. Tu tutoría de ${courseName} sigue el ${shortWhen(request.fromStart)}.`,
    sessionId: session.id,
    metadata: { requestId: request.id, actorName, courseName, toStart: new Date(request.toStart).toISOString() },
  });
}

/** Whoever had to answer receives: the proposal was withdrawn */
export async function notifyRescheduleWithdrawn(userId, { session, request, actorName }) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId,
    type: 'reschedule_withdrawn',
    message: `${actorName} retiró su propuesta de cambio de horario. Tu tutoría de ${courseName} sigue el ${shortWhen(request.fromStart)}.`,
    sessionId: session.id,
    metadata: { requestId: request.id, actorName, courseName },
  });
}

/** Guests of a group session receive: the session moved (they did not vote) */
export async function notifySessionRescheduled(userIds, { session, request }) {
  const courseName = session.course?.name || 'Tutoría';
  return Promise.all([...new Set(userIds)].map((userId) =>
    notify({
      userId,
      type: 'session_rescheduled',
      message: `Tu tutoría grupal de ${courseName} cambió de horario: ahora es el ${shortWhen(request.toStart)}. Si no puedes, puedes salir de la tutoría.`,
      sessionId: session.id,
      metadata: { requestId: request.id, courseName, toStart: new Date(request.toStart).toISOString() },
    }),
  ));
}

// ─── Payment events ───────────────────────────────────────────────────

/** Student receives: payment confirmed, session created */
export async function notifyPaymentConfirmed(studentId, session) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId: studentId,
    type: 'payment_confirmed',
    message: session.status === 'Pending'
      ? `Recibimos tu pago. Falta que tu tutor confirme la tutoría de ${courseName}: te avisamos.`
      : `Tu pago fue confirmado. Tu sesión de ${courseName} ha sido creada.`,
    sessionId: session.id,
    metadata: { courseName, awaitingTutor: session.status === 'Pending' },
  });
}

/** Student and tutor receive: a prepaid hours package was bought */
export async function notifyPackagePurchased({ packageId, student, tutor, course, hours }) {
  const metadata = {
    packageId, hours, courseId: course.id, courseName: course.name, studentName: student.name, tutorId: tutor.id, tutorName: tutor.name,
  };
  return Promise.all([
    notify({
      userId: student.id,
      type: 'package_purchased',
      message: `Tu pago fue confirmado. Tienes ${hours} horas de ${course.name} con ${tutor.name} para agendar.`,
      metadata,
    }),
    notify({
      userId: tutor.id,
      type: 'package_purchased',
      message: `${student.name} compró un paquete de ${hours} horas de ${course.name} contigo.`,
      metadata,
    }),
  ]);
}

const longDate = (date) => new Date(date).toLocaleDateString('es-CO', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota',
});

const packageMetadata = (pkg, extra = {}) => ({
  packageId: pkg.id, courseId: pkg.course.id, courseName: pkg.course.name, tutorId: pkg.tutor.id, tutorName: pkg.tutor.name, ...extra,
});

/** Student receives: hours of a prepaid package left and the last day to use them. */
export async function notifyPackageExpiring({ pkg, hoursLeft, lastDay }) {
  return notify({
    userId: pkg.student.id,
    type: 'package_expiring',
    message: `Te quedan ${hoursLeft} h de ${pkg.course.name} con ${pkg.tutor.name}. Úsalas a más tardar el ${longDate(lastDay)}: después se vencen.`,
    metadata: packageMetadata(pkg, { hoursLeft }),
  });
}

/** Student receives: the package expired with hours left. */
export async function notifyPackageExpired({ pkg, hoursLeft }) {
  return notify({
    userId: pkg.student.id,
    type: 'package_expired',
    message: `Se venció tu paquete de ${pkg.course.name} con ${pkg.tutor.name}. Quedaron ${hoursLeft} h sin usar.`,
    metadata: packageMetadata(pkg, { hoursLeft }),
  });
}

/** Student and tutor: the package was closed and its unused hours are refunded. */
export async function notifyPackageRefunded({ pkg, amount, byCalico }) {
  const pesos = `$${Number(amount).toLocaleString('es-CO')}`;
  return Promise.all([
    notify({
      userId: pkg.student.id,
      type: 'package_refunded',
      message: byCalico
        ? `Cerramos tu paquete de ${pkg.course.name} con ${pkg.tutor.name}. Te devolvemos ${pesos} por las horas que no usaste: escríbenos por WhatsApp y dinos cómo los quieres recibir.`
        : `Cerramos tu paquete de ${pkg.course.name} con ${pkg.tutor.name}. Te devolvemos ${pesos}.`,
      metadata: packageMetadata(pkg, { amount: Number(amount) }),
    }),
    notify({
      userId: pkg.tutor.id,
      type: 'package_refunded',
      message: `Se cerró el paquete de ${pkg.course.name} de ${pkg.student.name}. Las tutorías que ya diste se te pagan igual.`,
      metadata: packageMetadata(pkg, { studentName: pkg.student.name }),
    }),
  ]);
}

/** Calico moved the hours left of a package to another tutor: the three of them hear it. */
export async function notifyPackageTutorChanged({ pkg, fromTutor, hoursLeft }) {
  const metadata = packageMetadata(pkg, { studentName: pkg.student.name, hoursLeft });
  return Promise.all([
    [pkg.student.id, `Las ${hoursLeft} h que te quedan de ${pkg.course.name} ahora son con ${pkg.tutor.name}. Ya puedes agendar.`],
    [pkg.tutor.id, `Calico te asignó un paquete: ${pkg.student.name} tiene ${hoursLeft} h de ${pkg.course.name} para agendar contigo.`],
    [fromTutor.id, `Las horas que le quedaban a ${pkg.student.name} de ${pkg.course.name} pasaron a otro tutor. Las tutorías que ya diste se te pagan igual.`],
  ].map(([userId, message]) => notify({ userId, type: 'package_tutor_changed', message, metadata })));
}

export const EVENT_BELOW_MINIMUM_TYPE = 'event_below_minimum';

/**
 * Admins receive: a repaso starts soon without the students it needs. Someone
 * already told since `since` is skipped, so running the job twice in a day does
 * not repeat it. The dropdown writes the text in the reader's language.
 * @returns {Promise<number>} how many were told now
 */
export async function notifyEventBelowMinimum(adminIds, { event, confirmed, min, since }) {
  const told = new Set(await notificationRepo.findNotifiedAboutEvent({
    type: EVENT_BELOW_MINIMUM_TYPE, eventId: event.id, since,
  }));
  const sent = await Promise.all(adminIds.filter((id) => !told.has(id)).map((userId) => notify({
    userId,
    type: EVENT_BELOW_MINIMUM_TYPE,
    message: `«${event.title}» tiene ${confirmed} de los ${min} inscritos que necesita y empieza el ${longDate(event.startsAt)}. Decide si esperas o lo cancelas.`,
    metadata: { eventId: event.id, title: event.title, startsAt: event.startsAt, confirmed, min },
  })));
  return sent.filter(Boolean).length;
}

/** Same strings as in NotificationDropdown. */
export const CHAT_TYPES = Object.freeze({ MESSAGE: 'session_chat_message', ALERT: 'session_chat_alert' });

/** Whoever is not reading the chat receives: someone wrote. Never what they wrote. */
export async function notifyChatMessage(userId, { session, senderName }) {
  const courseName = session.course?.name || 'Tutoría';
  return notify({
    userId,
    type: CHAT_TYPES.MESSAGE,
    message: `${senderName} te escribió en el chat de tu tutoría de ${courseName}.`,
    sessionId: session.id,
    metadata: { senderName, courseName },
  });
}

/** Admins receive: a chat message shares a contact, a link or a payment outside Calico. */
export async function notifyChatAlert(adminIds, { session, senderName, flags }) {
  const courseName = session.course?.name || 'Tutoría';
  return Promise.all(adminIds.map((userId) => notify({
    userId,
    type: CHAT_TYPES.ALERT,
    message: `${senderName} pudo compartir un contacto o un pago por fuera en el chat de una tutoría de ${courseName}.`,
    sessionId: session.id,
    metadata: { senderName, courseName, flags },
  })));
}

/** Student receives: payment failed */
export async function notifyPaymentFailed(studentId, reference) {
  return notify({
    userId: studentId,
    type: 'payment_failed',
    message: 'Tu pago no pudo ser procesado. Por favor intenta nuevamente.',
    metadata: { reference },
  });
}

// ─── Review events ────────────────────────────────────────────────────

/** Tutor receives: a student submitted a review */
export async function notifyReviewReceived(tutorId, studentName, rating, sessionId) {
  return notify({
    userId: tutorId,
    type: 'review_received',
    message: `${studentName} te calificó con ${rating}/5.`,
    sessionId,
    metadata: { studentName, rating },
  });
}

/**
 * Tutor receives: reminder to rate their students after completing a session
 * (reciprocal review, estilo Uber). The resulting rating is private — students
 * are deliberately NOT notified when a tutor rates them.
 */
export async function notifyRateStudents(session) {
  const courseName = session.course?.name || 'Tutoría';
  const participants = session.participants || [];
  const firstName = participants[0]?.student?.name;
  const message =
    participants.length === 1 && firstName
      ? `¿Cómo te fue con ${firstName}? Califica a tu estudiante de ${courseName}.`
      : `Califica a tus estudiantes de ${courseName}.`;
  return notify({
    userId: session.tutorId,
    type: 'student_review_reminder',
    message,
    sessionId: session.id,
    metadata: { courseName },
  });
}

// ─── Session reminder (prepared for future cron) ──────────────────────

/** Both tutor and students receive: reminder before session starts */
export async function notifySessionReminder(session) {
  const courseName = session.course?.name || 'Tutoría';
  const promises = [];

  // Notify tutor
  promises.push(
    notify({
      userId: session.tutorId,
      type: 'session_reminder',
      message: `Tienes una tutoría de ${courseName} próximamente.`,
      sessionId: session.id,
      metadata: { courseName },
    }),
  );

  // Notify all students
  for (const p of session.participants || []) {
    promises.push(
      notify({
        userId: p.studentId,
        type: 'session_reminder',
        message: `Tu tutoría de ${courseName} comienza pronto.`,
        sessionId: session.id,
        metadata: { courseName },
      }),
    );
  }

  return Promise.all(promises);
}

// ─── Tutor approval/rejection events ──────────────────────────────────

/** User receives: their tutor application was approved */
export async function notifyTutorApproved(userId) {
  return notify({
    userId,
    type: 'tutor_approved',
    message: '¡Felicidades! Tu solicitud para ser tutor ha sido aprobada. Ahora puedes ofrecer tus cursos.',
    metadata: {},
  });
}

/** User receives: their tutor application was rejected */
export async function notifyTutorRejected(userId, reason = null) {
  return notify({
    userId,
    type: 'tutor_rejected',
    message: 'Lamentablemente, tu solicitud para ser tutor fue rechazada. Por favor contacta a nuestro equipo para más información.',
    metadata: { reason },
  });
}

// ─── Availability reminder (admin → tutor) ────────────────────────────

export const AVAILABILITY_REMINDER_TYPE = 'availability_reminder';

/**
 * Tutor receives: an admin reminded them to publish their availability.
 * Doubles as the "last reminded at" record: the admin panel reads the newest
 * notification of this type per tutor to avoid spamming the same person.
 */
export async function notifyAvailabilityReminder(userId, { sentById = null, email = null } = {}) {
  // El correo con los detalles suele caer en la pestaña "Promociones" de
  // Gmail (llega sin notificación), así que la notificación in-app dice
  // dónde buscarlo; en otros proveedores la pista es la bandeja de spam.
  const domain = String(email ?? '').split('@')[1]?.toLowerCase() ?? '';
  const isGmail = domain === 'gmail.com' || domain === 'googlemail.com';
  const whereToLook = isGmail
    ? 'búscalo en la pestaña Promociones de Gmail'
    : 'si no lo ves en tu bandeja principal, revisa Promociones o Spam';
  const emailPart = email
    ? ` Te enviamos los detalles a ${email}: ${whereToLook}.`
    : ` Te enviamos los detalles por correo: ${whereToLook}.`;

  return notify({
    userId,
    type: AVAILABILITY_REMINDER_TYPE,
    message: `Tu perfil no aparece en la lista de tutores porque no tienes suficiente disponibilidad publicada.${emailPart} Configura tu horario para que los estudiantes puedan encontrarte.`,
    metadata: { sentById, email, mailboxHint: isGmail ? 'gmail_promotions' : 'spam' },
  });
}

/**
 * Newest availability-reminder notification per user, in one query.
 * @param {string[]} userIds
 * @returns {Promise<Map<string, Date>>} userId → createdAt
 */
export async function getLastAvailabilityReminderAt(userIds) {
  const ids = [...new Set((userIds ?? []).filter(Boolean))];
  if (ids.length === 0) return new Map();
  const rows = await notificationRepo.findLatestByType(ids, AVAILABILITY_REMINDER_TYPE);
  return new Map(rows.map((r) => [r.userId, r.createdAt]));
}

// ─── New semester (admin → all tutors, plan F9.8) ─────────────────────

export const SEMESTER_RESTART_TYPE = 'semester_restart';

/** Every tutor receives: a new semester, publish your hours again (plan F9.8). Best effort. */
export async function notifySemesterRestart(tutorIds) {
  if (tutorIds.length === 0) return;
  try {
    await notificationRepo.createMany(tutorIds.map((userId) => ({
      userId,
      type: SEMESTER_RESTART_TYPE,
      message: 'Empezó un semestre nuevo y tu horario anterior se borró. Mira los videos, lee las reglas y publica tu horario para volver a aparecer en las búsquedas.',
    })));
  } catch (err) {
    console.error(`[Notification] Failed to create (type=${SEMESTER_RESTART_TYPE}):`, err.message);
  }
}

// ─── "Pide esta materia" (admin → tutor, plan F9.2) ───────────────────

export const COURSE_RECRUIT_TYPE = 'course_recruit_invite';

/**
 * Tutor receives: students are waiting for a course nobody offers and they
 * could request it. Doubles as the "last invited for this course" record
 * (metadata.courseId): the admin panel reads it to keep a margin between
 * invites for the same course.
 */
export async function notifyCourseRecruit(
  userId,
  { courseId, courseCode, courseName, waiting, sentById = null, email = null },
) {
  const people = waiting === 1 ? '1 estudiante está esperando' : `${waiting} estudiantes están esperando`;
  const emailPart = email ? ` Te enviamos los detalles a ${email}.` : '';

  return notify({
    userId,
    type: COURSE_RECRUIT_TYPE,
    message: `${people} tutor para ${courseName} (${courseCode}). Si la puedes dictar, pídela en Materias.${emailPart}`,
    metadata: { courseId, courseCode, courseName, waiting, sentById, email },
  });
}

// ─── Course approval/rejection events ──────────────────────────────────

/** Tutor receives: their requested course was approved */
export async function notifyCourseApproved(tutorId, courseName) {
  return notify({
    userId: tutorId,
    type: 'course_approved',
    message: `Tu solicitud para enseñar "${courseName}" ha sido aprobada. ¡Ahora puedes recibir estudiantes en este curso!`,
    metadata: { courseName },
  });
}

/** Tutor receives: their requested course was rejected */
export async function notifyCourseRejected(tutorId, courseName, reason = null) {
  return notify({
    userId: tutorId,
    type: 'course_rejected',
    message: `Tu solicitud para enseñar "${courseName}" fue rechazada. Por favor contacta a nuestro equipo para más información.`,
    metadata: { courseName, reason },
  });
}
