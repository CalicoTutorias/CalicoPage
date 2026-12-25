/**
 * AdminService
 * Client-side wrapper for /api/admin/** endpoints. All calls go through
 * authFetch so the JWT is attached automatically.
 *
 * Surface mirrors src/lib/services/admin.service.js but exposes a thin
 * `{ ok, status, ...data }` shape that the UI maps to render states.
 */

import { authFetch, authFetchBlob } from '../authFetch';

const BASE = '/api/admin';

/** Query string of the /home/admin/tutorias filters (see /api/admin/sessions). */
function sessionFilterParams({ statuses = [], from, to, search, upcoming, missingMeet, noShow, chatAlert, includeTest } = {}) {
  const params = new URLSearchParams();
  for (const s of statuses) params.append('status', s);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (search?.trim()) params.set('search', search.trim());
  if (upcoming) params.set('upcoming', 'true');
  if (missingMeet) params.set('missingMeet', 'true');
  if (noShow) params.set('noShow', 'true');
  if (chatAlert) params.set('chatAlert', 'true');
  if (includeTest) params.set('includeTest', 'true');
  return params;
}

class AdminServiceClass {
  // ─── Inicio (bandeja «Requiere acción») ───────────────────────────────

  async getInbox() {
    const { ok, status, data } = await authFetch(`${BASE}/inbox`);
    return { ok, status, ...(data || {}) };
  }

  // ─── Reclutamiento y solicitudes de materia ───────────────────────────

  async getRecruitmentDemand() {
    const { ok, status, data } = await authFetch(`${BASE}/course-notify-subscriptions/demand`);
    return { ok, status, ...(data || {}) };
  }

  /**
   * Personas → Seguimiento (plan F9.1): rechazos y cancelaciones de cada tutor
   * en el periodo ('current' | 'previous' | 'all').
   */
  async getTutorFollowUp(period) {
    const qs = period ? `?period=${encodeURIComponent(period)}` : '';
    const { ok, status, data } = await authFetch(`${BASE}/tutors/follow-up${qs}`);
    return { ok, status, ...(data || {}) };
  }

  /**
   * Aviso "pide esta materia" a los tutores de la carrera (plan F9.2).
   * Devuelve { course, waiting, sent, failed, skipped }.
   */
  async sendCourseRecruitInvites(courseId) {
    const { ok, status, data } = await authFetch(
      `${BASE}/courses/${encodeURIComponent(courseId)}/recruit-tutors`,
      { method: 'POST' },
    );
    return { ok, status, ...(data || {}) };
  }

  /** Personas → Tutores (plan F9.8): last semester restart and who is still missing steps. */
  async getSemesterStatus() {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/semester-restart`);
    return { ok, status, ...(data || {}) };
  }

  /** Deletes every tutor's published hours and restarts their first steps. */
  async restartSemester() {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/semester-restart`, {
      method: 'POST', body: JSON.stringify({ confirm: true }),
    });
    return { ok, status, ...(data || {}) };
  }

  async listPendingCourseRequests() {
    const { ok, status, data } = await authFetch(`${BASE}/tutor-courses`);
    return { ok, status, ...(data || {}) };
  }

  // ─── Listing ──────────────────────────────────────────────────────────

  async listPendingApplications({ limit = 50, offset = 0 } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    const { ok, status, data } = await authFetch(`${BASE}/tutors/pending?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async listApprovedTutors({ status: statusFilter = 'active', search, courseId, limit = 50, offset = 0 } = {}) {
    const params = new URLSearchParams({
      status: statusFilter,
      limit: String(limit),
      offset: String(offset),
    });
    if (search) params.set('search', search);
    if (courseId) params.set('courseId', courseId);
    const { ok, status, data } = await authFetch(`${BASE}/tutors?${params}`);
    return { ok, status, ...(data || {}) };
  }

  /** Course catalog with the test courses, for admin course filters. */
  async listCourses() {
    const { ok, status, data } = await authFetch('/api/courses?includeTest=1');
    return { ok, status, ...(data || {}) };
  }

  async getTutorDetail(userId) {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/${userId}`);
    return { ok, status, ...(data || {}) };
  }

  /** Signed URL (5 min) of the grades in the person's last tutor application. */
  async getTutorGradesUrl(userId) {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/${userId}/grades`);
    return { ok, status, ...(data || {}) };
  }

  // ─── Users directory ──────────────────────────────────────────────────

  async listUsers({ role = 'all', search, sort = 'recent', limit = 50, offset = 0 } = {}) {
    const params = new URLSearchParams({ role, sort, limit: String(limit), offset: String(offset) });
    if (search) params.set('search', search);
    const { ok, status, data } = await authFetch(`${BASE}/users?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async getUserProfile(userId) {
    const { ok, status, data } = await authFetch(`${BASE}/users/${userId}`);
    return { ok, status, ...(data || {}) };
  }

  /**
   * Moderation list of tutor→student reviews received by a user, optionally
   * filtered by materia (resolved server-side through the session→course
   * relation). Admin-only; this is the only path that exposes the comment text.
   */
  async getUserStudentReviews(userId, { courseId } = {}) {
    const params = new URLSearchParams();
    if (courseId) params.set('courseId', courseId);
    const qs = params.toString();
    const { ok, status, data } = await authFetch(
      `${BASE}/users/${userId}/student-reviews${qs ? `?${qs}` : ''}`,
    );
    return { ok, status, ...(data || {}) };
  }

  // ─── Mutations ────────────────────────────────────────────────────────

  async approveTutor(userId, courseIds) {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/${userId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ courseIds }),
    });
    return { ok, status, ...(data || {}) };
  }

  async rejectTutor(userId, reason) {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/${userId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return { ok, status, ...(data || {}) };
  }

  async suspendTutor(userId, reason) {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/${userId}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return { ok, status, ...(data || {}) };
  }

  async reinstateTutor(userId) {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/${userId}/reinstate`, {
      method: 'POST',
    });
    return { ok, status, ...(data || {}) };
  }

  /**
   * Recordatorio "pon tu horario" a UN tutor que hoy no aparece para los
   * estudiantes (correo + notificación in-app).
   */
  async sendAvailabilityReminder(userId) {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/${userId}/availability-reminder`, {
      method: 'POST',
    });
    return { ok, status, ...(data || {}) };
  }

  /**
   * Recordatorio masivo: sin `userIds` va a todos los tutores activos que no
   * aparecen en las búsquedas. Devuelve { sent, failed, skipped }.
   */
  async sendAvailabilityReminders(userIds) {
    const { ok, status, data } = await authFetch(`${BASE}/tutors/availability-reminder`, {
      method: 'POST',
      body: JSON.stringify(Array.isArray(userIds) ? { userIds } : {}),
    });
    return { ok, status, ...(data || {}) };
  }

  // ─── Per-course management for an already-approved tutor ──────────────

  async assignCoursesToTutor(userId, courseIds, status = 'Approved') {
    const { ok, status: httpStatus, data } = await authFetch(
      `${BASE}/tutors/${userId}/courses`,
      { method: 'POST', body: JSON.stringify({ courseIds, status }) },
    );
    return { ok, status: httpStatus, ...(data || {}) };
  }

  async setTutorCourseStatus(userId, courseId, newStatus) {
    const { ok, status: httpStatus, data } = await authFetch(
      `${BASE}/tutors/${userId}/courses/${courseId}`,
      { method: 'PUT', body: JSON.stringify({ status: newStatus }) },
    );
    return { ok, status: httpStatus, ...(data || {}) };
  }

  // ─── Metrics (dashboard) ──────────────────────────────────────────────

  async metricsOverview() {
    const { ok, status, data } = await authFetch(`${BASE}/metrics/overview`);
    return { ok, status, ...(data || {}) };
  }

  async metricsSessions({ weeks = 12 } = {}) {
    const { ok, status, data } = await authFetch(`${BASE}/metrics/sessions?weeks=${weeks}`);
    return { ok, status, ...(data || {}) };
  }

  async metricsRevenue({ months = 12 } = {}) {
    const { ok, status, data } = await authFetch(`${BASE}/metrics/revenue?months=${months}`);
    return { ok, status, ...(data || {}) };
  }

  async metricsTopCourses({ days = 30, limit = 10 } = {}) {
    const params = new URLSearchParams({ days: String(days), limit: String(limit) });
    const { ok, status, data } = await authFetch(`${BASE}/metrics/top-courses?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async metricsActiveTutors({ days = 30, limit = 10 } = {}) {
    const params = new URLSearchParams({ days: String(days), limit: String(limit) });
    const { ok, status, data } = await authFetch(`${BASE}/metrics/active-tutors?${params}`);
    return { ok, status, ...(data || {}) };
  }

  /** Period-bound metrics: { period, previousPeriod, buckets, summary, composition, rankings }. */
  async metricsPeriod({ from, to, bucket }) {
    const params = new URLSearchParams({ from, to, bucket });
    const { ok, status, data } = await authFetch(`${BASE}/metrics/period?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async metricsEventEarnings({ months = 12, from, to } = {}) {
    const params = from && to ? new URLSearchParams({ from, to }) : new URLSearchParams({ months: String(months) });
    const { ok, status, data } = await authFetch(`${BASE}/metrics/event-earnings?${params}`);
    return { ok, status, ...(data || {}) };
  }

  // ─── Sessions operations (/home/admin/tutorias) ───────────────────────

  async listSessions(filters = {}, { limit = 25, offset = 0 } = {}) {
    const params = sessionFilterParams(filters);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    const { ok, status, data } = await authFetch(`${BASE}/sessions?${params}`);
    return { ok, status, ...(data || {}) };
  }

  /** Download the CSV of the current filters through a temporary <a download>. */
  async downloadSessionsCsv(filters = {}) {
    const { ok, status, blob } = await authFetchBlob(`${BASE}/sessions/export?${sessionFilterParams(filters)}`);
    if (!ok || !blob) return { ok: false, success: false, status };
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tutorias-${new Date().toLocaleDateString('en-CA')}.csv`; // local YYYY-MM-DD
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { ok: true, success: true, status };
  }

  /** Detail of one session: people, the student's request and files, payments, reassignability. */
  async getSessionDetail(sessionId) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}`);
    return { ok, status, ...(data || {}) };
  }

  /** Tutors who offer the session's course, flagged `busy` when they overlap it. */
  async listReassignCandidates(sessionId) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/reassign`);
    return { ok, status, ...(data || {}) };
  }

  /** Hand the session to another tutor (same payment and Meet link). */
  async reassignSessionTutor(sessionId, { tutorId, reason }) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/reassign`, {
      method: 'POST',
      body: JSON.stringify(reason ? { tutorId, reason } : { tutorId }),
    });
    return { ok, status, ...(data || {}) };
  }

  /** Cancel the session on behalf of Calico (deletes the Meet, tells tutor and students). */
  async cancelSession(sessionId, { reason, requestedBy }) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify(requestedBy ? { reason, requestedBy } : { reason }),
    });
    return { ok, status, ...(data || {}) };
  }

  /** Other upcoming sessions of the same tutor and student whose Meet a rescheduled one can share. */
  async listRescheduleSiblings(sessionId) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/reschedule`);
    return { ok, status, ...(data || {}) };
  }

  /** Move the session to a new start (same duration); optionally share a back-to-back session's Meet. */
  async rescheduleSession(sessionId, { startTimestamp, shareMeetWithSessionId }) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/reschedule`, {
      method: 'POST',
      body: JSON.stringify(shareMeetWithSessionId ? { startTimestamp, shareMeetWithSessionId } : { startTimestamp }),
    });
    return { ok, status, ...(data || {}) };
  }

  /**
   * Decide the open "No llegó" report of a session.
   * @param {{ outcome: string, startTimestamp?: string, note?: string }} decision
   */
  async decideNoShow(sessionId, decision) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/no-show`, {
      method: 'POST',
      body: JSON.stringify(decision),
    });
    return { ok, status, ...(data || {}) };
  }

  /** The chat between tutor and students, with its alerts. */
  async getSessionChat(sessionId) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/chat`);
    return { ok, status, ...(data || {}) };
  }

  /** Mark the chat's alerts as reviewed, up to the last message seen (`until`, ISO). */
  async reviewSessionChat(sessionId, until) {
    const { ok, status, data } = await authFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/chat/review`, {
      method: 'POST',
      body: JSON.stringify({ until }),
    });
    return { ok, status, ...(data || {}) };
  }

  /** Payment intents that took money without a booking ("Pagos sin tutoría"). */
  async listUnbookedPayments() {
    const { ok, status, data } = await authFetch(`${BASE}/payments/unbooked`);
    return { ok, status, ...(data || {}) };
  }

  /**
   * Replay a Wompi transaction through the standard checkout contract
   * (POST /api/admin/payments/reconcile, audited server-side). Without a
   * transactionId the server uses the one pinned on the intent.
   */
  async reconcilePayment({ transactionId, reference }) {
    const body = transactionId ? { transactionId, reference } : { reference };
    const { ok, status, data } = await authFetch(`${BASE}/payments/reconcile`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return { ok, status, ...(data || {}) };
  }

  // ─── Growth (retention + profitability) ───────────────────────────────

  async metricsRetention({ days = 90, careerId, fresh = false } = {}) {
    const params = new URLSearchParams({ days: String(days) });
    if (careerId) params.set('careerId', careerId);
    if (fresh) params.set('fresh', '1');
    const { ok, status, data } = await authFetch(`${BASE}/metrics/retention?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async metricsRetentionCohorts({ months = 12, careerId, fresh = false } = {}) {
    const params = new URLSearchParams({ months: String(months) });
    if (careerId) params.set('careerId', careerId);
    if (fresh) params.set('fresh', '1');
    const { ok, status, data } = await authFetch(`${BASE}/metrics/retention/cohorts?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async metricsProfitability({ days = 90, fresh = false } = {}) {
    const params = new URLSearchParams({ days: String(days) });
    if (fresh) params.set('fresh', '1');
    const { ok, status, data } = await authFetch(`${BASE}/metrics/profitability?${params}`);
    return { ok, status, ...(data || {}) };
  }

  // ─── Tutor payouts ────────────────────────────────────────────────────

  async listPayouts({ view = 'byTutor', payout, type, limit, offset } = {}) {
    const params = new URLSearchParams({ view });
    if (payout) params.set('payout', payout);
    if (type) params.set('type', type);
    if (limit !== undefined) params.set('limit', String(limit));
    if (offset !== undefined) params.set('offset', String(offset));
    const { ok, status, data } = await authFetch(`${BASE}/payouts?${params}`);
    return { ok, status, ...(data || {}) };
  }

  /** Repasos whose tutors still have money to receive. */
  async listEventPayouts() {
    const { ok, status, data } = await authFetch(`${BASE}/payouts/events`);
    if (ok && data?.success) return { success: true, events: data.events, totalOwed: data.totalOwed };
    return { success: false, error: status === 429 ? null : data?.error || null, status };
  }

  /** `transfer` = { accountId, paidAt, proofS3Key } of the transfer (finance ledger). */
  /** Short-lived URL of the proof of the transfer that paid this payment out. */
  async getPayoutProofUrl(paymentId) {
    const { ok, status, data } = await authFetch(`${BASE}/payouts/${paymentId}/proof`);
    return { ok, status, ...(data || {}) };
  }

  async markPayoutPaid(paymentId, note, transfer = {}) {
    const { ok, status, data } = await authFetch(`${BASE}/payouts/${paymentId}/mark-paid`, {
      method: 'POST',
      body: JSON.stringify({ ...(note ? { note } : {}), ...transfer }),
    });
    return { ok, status, ...(data || {}) };
  }

  async bulkMarkPayoutsPaid(paymentIds, note, transfer = {}) {
    const { ok, status, data } = await authFetch(`${BASE}/payouts/bulk-mark-paid`, {
      method: 'POST',
      body: JSON.stringify({ paymentIds, ...(note ? { note } : {}), ...transfer }),
    });
    return { ok, status, ...(data || {}) };
  }

  // ─── Manual sessions ─────────────────────────────────────────────────

  async listManualSessions({ limit = 20, offset = 0 } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    const { ok, status, data } = await authFetch(`${BASE}/manual-sessions?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async listManualSessionTutors(courseId) {
    const params = new URLSearchParams({ courseId });
    const { ok, status, data } = await authFetch(`${BASE}/manual-sessions/tutors?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async getManualSessionAvailability(tutorId) {
    const params = new URLSearchParams({ tutorId });
    const { ok, status, data } = await authFetch(`${BASE}/manual-sessions/availability?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async searchManualSessionStudents(query) {
    const params = new URLSearchParams({ q: query });
    const { ok, status, data } = await authFetch(`${BASE}/manual-sessions/students?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async createManualSession(payload) {
    const { ok, status, data } = await authFetch(`${BASE}/manual-sessions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { ok, status, ...(data || {}) };
  }

  async listSessionPackages() {
    const { ok, status, data } = await authFetch(`${BASE}/manual-sessions/packages`);
    return { ok, status, ...(data || {}) };
  }

  async closeSessionPackage(packageId) {
    const { ok, status, data } = await authFetch(`${BASE}/manual-sessions/packages/${packageId}/close`, {
      method: 'POST',
    });
    return { ok, status, ...(data || {}) };
  }

  // ─── Prepaid packages (bought on the page) ───────────────────────────

  /** @param {{ status?: 'ACTIVE'|'CLOSED', search?: string, limit?: number, offset?: number }} query */
  async listPrepaidPackages({ status, search, limit = 25, offset = 0 } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (status) params.set('status', status);
    if (search) params.set('search', search);
    const { ok, status: httpStatus, data } = await authFetch(`${BASE}/packages?${params}`);
    return { ok, status: httpStatus, ...(data || {}) };
  }

  /** Close the package and give back every hour left. */
  async refundPackage(packageId, reason) {
    const { ok, status, data } = await authFetch(`${BASE}/packages/${packageId}/refund`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return { ok, status, ...(data || {}) };
  }

  async listPackageTutors(packageId) {
    const { ok, status, data } = await authFetch(`${BASE}/packages/${packageId}/tutor`);
    return { ok, status, ...(data || {}) };
  }

  /** The hours left go to another tutor, at the same price. */
  async changePackageTutor(packageId, tutorId) {
    const { ok, status, data } = await authFetch(`${BASE}/packages/${packageId}/tutor`, {
      method: 'POST',
      body: JSON.stringify({ tutorId }),
    });
    return { ok, status, ...(data || {}) };
  }

  /** Presign -> PUT to S3 -> register, which marks the payment as paid. */
  async uploadManualPaymentProof(sessionId, file) {
    const proofUrl = `${BASE}/manual-sessions/${sessionId}/payment-proof`;

    const presign = await authFetch(`${proofUrl}/presigned-url`, {
      method: 'POST',
      body: JSON.stringify({ mimeType: file.type, fileSize: file.size }),
    });
    if (!presign.ok || !presign.data?.success) {
      return { ok: false, status: presign.status, ...(presign.data || {}) };
    }

    const { uploadUrl, s3Key, contentType } = presign.data;
    try {
      const s3Res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType, 'x-amz-tagging': 'status=unconfirmed' },
        body: file,
      });
      if (!s3Res.ok) return { ok: false, status: s3Res.status, error: 'UPLOAD_FAILED' };
    } catch {
      return { ok: false, error: 'UPLOAD_FAILED' };
    }

    const { ok, status, data } = await authFetch(proofUrl, {
      method: 'POST',
      body: JSON.stringify({ s3Key }),
    });
    return { ok, status, ...(data || {}) };
  }

  async getManualPaymentProofUrl(sessionId) {
    const { ok, status, data } = await authFetch(`${BASE}/manual-sessions/${sessionId}/payment-proof`);
    return { ok, status, ...(data || {}) };
  }

  // ─── Courses management ──────────────────────────────────────────────

  async createCourse(payload) {
    const { ok, status, data } = await authFetch(`${BASE}/courses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { ok, status, ...(data || {}) };
  }

  /** Paginated, server-filtered catalog for /home/admin/courses. */
  async listAdminCourses({ search, limit = 20, offset = 0 } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (search?.trim()) params.set('search', search.trim());
    const { ok, status, data } = await authFetch(`${BASE}/courses?${params}`);
    return { ok, status, ...(data || {}) };
  }

  /** Partial update: any of code, name, complexity, careerId, aliases, basePrice. */
  async updateCourse(courseId, changes) {
    const { ok, status, data } = await authFetch(`${BASE}/courses`, {
      method: 'PATCH',
      body: JSON.stringify({ courseId, ...changes }),
    });
    return { ok, status, ...(data || {}) };
  }

  async listCourseSuggestions({ status: suggestionStatus = 'Pending' } = {}) {
    const params = new URLSearchParams({ status: suggestionStatus });
    const { ok, status, data } = await authFetch(`${BASE}/course-suggestions?${params}`);
    return { ok, status, ...(data || {}) };
  }

  async approveCourseSuggestion(suggestionId, payload) {
    const { ok, status, data } = await authFetch(
      `${BASE}/course-suggestions/${suggestionId}/approve`,
      { method: 'POST', body: JSON.stringify(payload || {}) },
    );
    return { ok, status, ...(data || {}) };
  }

  async rejectCourseSuggestion(suggestionId) {
    const { ok, status, data } = await authFetch(
      `${BASE}/course-suggestions/${suggestionId}/reject`,
      { method: 'POST' },
    );
    return { ok, status, ...(data || {}) };
  }

  // ─── Audit log ────────────────────────────────────────────────────────

  async listAuditLog({ action, adminId, targetType, from, to, limit = 50, offset = 0 } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (action)     params.set('action', action);
    if (adminId)    params.set('adminId', adminId);
    if (targetType) params.set('targetType', targetType);
    if (from)       params.set('from', from);
    if (to)         params.set('to', to);
    const { ok, status, data } = await authFetch(`${BASE}/audit?${params}`);
    return { ok, status, ...(data || {}) };
  }
}

export const AdminService = new AdminServiceClass();
export default AdminService;
