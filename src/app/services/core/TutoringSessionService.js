/**
 * TutoringSessionService
 *
 * Service to manage tutoring sessions.
 * Uses authFetch to automatically inject the JWT token.
 * Never throws on HTTP errors — returns null / empty defaults instead.
 */

import { authFetch } from '../authFetch';

import { API_URL as API_BASE_URL } from '@/config/api';

class TutoringSessionServiceClass {
  /**
   * Get a specific session by ID
   * @returns {Promise<Object|null>}
   */
  async getSessionById(sessionId) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}`);
    if (ok && data?.success) return data.session || null;
    return null;
  }

  /**
   * Get sessions for the authenticated user
   * @param {'tutor'|'student'} role
   * @param {string} [status]
   * @returns {Promise<Array>}
   */
  async getMySessions(role, status = null) {
    const params = new URLSearchParams({ role });
    if (status) params.append('status', status);
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions?${params.toString()}`);
    if (ok && data?.success) return data.sessions || [];
    return [];
  }

  /**
   * Get all sessions for the authenticated tutor
   * @returns {Promise<Array>}
   */
  async getTutorSessions(status = null) {
    return this.getMySessions('tutor', status);
  }

  /**
   * Get all sessions for the authenticated student
   * @returns {Promise<Array>}
   */
  async getStudentSessions(status = null) {
    return this.getMySessions('student', status);
  }

  /**
   * Figures for the tutor home (GET /api/tutor/stats), computed on the server.
   * @param {string} [courseId] only that course (tutor course page)
   * @returns {Promise<{ scheduled, held, totalEarnings, weeklySessions, weeklyEarnings, studentRetention }|null>}
   */
  async getTutorDashboardStats(courseId = null) {
    const query = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
    const { ok, data } = await authFetch(`${API_BASE_URL}/tutor/stats${query}`);
    if (ok && data?.success) return data.stats || null;
    return null;
  }

  /**
   * Get pending sessions for the authenticated tutor
   * @returns {Promise<Array>}
   */
  async getPendingSessionsForTutor() {
    return this.getMySessions('tutor', 'Pending');
  }

  /**
   * Create a new tutoring session (student action)
   * @returns {Promise<{ success: boolean, session: Object|null, error?: string }>}
   */
  async createSession(sessionData) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions`, {
      method: 'POST',
      body: JSON.stringify(sessionData),
    });

    if (ok && data?.success) return { success: true, session: data.session || null };
    const errorMsg = data?.error || data?.message || 'Failed to create session';
    console.error('Error creating session:', errorMsg);
    return { success: false, session: null, error: errorMsg };
  }

  /**
   * Accept a tutoring session (tutor action)
   * @returns {Promise<{ success: boolean, session: Object|null, error?: string }>}
   */
  async acceptSession(sessionId) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/accept`, {
      method: 'PUT',
    });
    if (ok && data?.success) return { success: true, session: data.session || null };
    return { success: false, session: null, error: data?.error || 'Failed to accept session' };
  }

  /**
   * Reject a tutoring session (tutor action)
   * @param {string} sessionId
   * @param {string} [reason]
   * @returns {Promise<{ success: boolean, session: Object|null, error?: string }>}
   */
  async rejectSession(sessionId, reason = '') {
    const params = reason ? `?reason=${encodeURIComponent(reason)}` : '';
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/reject${params}`, {
      method: 'PUT',
    });
    if (ok && data?.success) return { success: true, session: data.session || null };
    return { success: false, session: null, error: data?.error || 'Failed to reject session' };
  }

  /**
   * Cancel a session (the tutor or the student who booked), or say how to get
   * the refund of one the tutor or Calico canceled.
   * @param {string} sessionId
   * @param {{ reason?: string, refundMethod?: string, refundMethodDetails?: string, expectedRefund?: number }} payload
   * @returns {Promise<{ success: boolean, session: Object|null, refund?: Object|number, code?: string }>}
   *   `refund`: { original, amount, percent, method }; with code REFUND_CHANGED, the new amount.
   */
  async cancelSession(sessionId, payload = {}) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/cancel`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (ok && data?.success) return { success: true, session: data.session || null, refund: data.refund };
    return { success: false, session: null, code: data?.code, refund: data?.refund };
  }

  /**
   * Mark a session as completed (tutor action)
   * @returns {Promise<{ success: boolean, session: Object|null, error?: string }>}
   */
  async completeSession(sessionId) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/complete`, {
      method: 'PUT',
    });
    if (ok && data?.success) return { success: true, session: data.session || null };
    return { success: false, session: null, error: data?.error || 'Failed to complete session' };
  }

  /**
   * Get student dashboard stats (sessions this week, total completed, active courses, avg rating).
   * @returns {Promise<{ sessionsThisWeek, totalCompleted, activeCoursesCount, averageRating }|null>}
   */
  async getMyStats() {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/stats`);
    if (ok && data?.success) return data.stats || null;
    return null;
  }

  /**
   * The latest 100 sessions of the user for "Mis sesiones". Unlike the lists
   * above, it tells a failure apart from having none. A student's come with
   * their reviews (asking for them also prepares the pending ones).
   * @param {'tutor'|'student'} role
   * @returns {Promise<{ success: boolean, sessions: Array }>}
   */
  async listMine(role) {
    const params = new URLSearchParams({ role, limit: '100' });
    if (role === 'student') params.set('includeReviews', 'true');
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions?${params.toString()}`);
    return ok && data?.success
      ? { success: true, sessions: data.sessions || [] }
      : { success: false, sessions: [] };
  }

  /**
   * Create or update a review for a completed session
   * @param {string} sessionId
   * @param {object} reviewData - { revieweeId, score (1-5), comment? }
   * @returns {Promise<{ success: boolean, review: Object|null, updated: boolean, error?: string }>}
   */
  async submitReview(sessionId, reviewData) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/reviews`, {
      method: 'POST',
      body: JSON.stringify(reviewData),
    });

    if (ok && data?.success) {
      return {
        success: true,
        review: data.review || null,
        updated: data.updated || false,
      };
    }

    const errorMsg = data?.error || 'Failed to submit review';
    console.error('Error submitting review:', errorMsg);
    return { success: false, review: null, updated: false, error: errorMsg };
  }

  /**
   * Submit (or edit) a tutor→student review for a finished session (tutor action).
   * @param {string} sessionId
   * @param {{ studentId: string, rating: number, comment?: string }} reviewData
   * @returns {Promise<{ success: boolean, review: Object|null, updated: boolean, error?: string }>}
   */
  async submitStudentReview(sessionId, reviewData) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/student-reviews`, {
      method: 'POST',
      body: JSON.stringify(reviewData),
    });

    // Write-only + write-once: the server returns only a status, never the
    // stored comment/rating. A 409 (ALREADY_REVIEWED) means it was already
    // published — surface it so the UI can mark that student as done.
    if (ok && data?.success) {
      return { success: true, status: data.status || 'done' };
    }

    const errorMsg = data?.error || 'Failed to submit student review';
    if (data?.code !== 'ALREADY_REVIEWED') {
      console.error('Error submitting student review:', errorMsg);
    }
    return { success: false, error: errorMsg, code: data?.code || null };
  }

  /**
   * Content-free status of the tutor's ratings for a session:
   * `[{ studentId, status }]`. Powers the rate-students modal (which students
   * are still pending) WITHOUT exposing any rating or comment.
   * @returns {Promise<Array<{ studentId: string, status: string }>>}
   */
  async getMyStudentReviewTargets(sessionId) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/student-reviews`);
    if (ok && data?.success) return data.targets || [];
    return [];
  }

  /**
   * The caller's own aggregate rating as a student (number only).
   * @returns {Promise<{ average: number, count: number }|null>}
   */
  async getMyStudentRating() {
    const { ok, data } = await authFetch(`${API_BASE_URL}/users/me/student-rating`);
    if (ok && data?.success) return { average: data.average ?? 0, count: data.count ?? 0 };
    return null;
  }
}

// Export singleton instance
export const TutoringSessionService = new TutoringSessionServiceClass();
export default TutoringSessionService;
