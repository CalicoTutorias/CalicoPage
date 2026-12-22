/**
 * Who asked for a cancellation that an admin makes from Tutorías (plan F9.1).
 * Client- and server-safe: the admin form and the API speak the same values.
 *
 *   - calico: Calico decided it (the default). The session counts as canceled
 *             by Calico, nobody's record changes.
 *   - tutor:  the tutor asked Calico to cancel (WhatsApp, a call…). The
 *             session is charged to the tutor (`sessions.cancelled_by` = the
 *             tutor) so it shows in Personas → Seguimiento, and the students
 *             hear that the tutor canceled. The audit row keeps the admin.
 */
export const ADMIN_CANCEL_REQUESTERS = ['calico', 'tutor'];

export const DEFAULT_ADMIN_CANCEL_REQUESTER = 'calico';
