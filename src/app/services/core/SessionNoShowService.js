/**
 * SessionNoShowService — frontend
 *
 * "No llegó": whoever came to a session reports that the other side did not.
 * Every call goes through authFetch and never throws: failures come back as
 * `{ success: false, code }` for the UI to translate.
 *
 * Backend:
 *   GET  /api/sessions/:id/no-show   { role, report, canReport, opensAt, fromPackage }
 *   POST /api/sessions/:id/no-show   { note? }
 */

import { authFetch } from '../authFetch';

import { API_URL as API_BASE_URL } from '@/config/api';

const failure = (status, data) => ({
  success: false,
  code: status === 429 ? 'RATE_LIMITED' : data?.error || 'INTERNAL_ERROR',
});

class SessionNoShowServiceClass {
  async getForSession(sessionId) {
    const { ok, status, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/no-show`);
    if (!ok || !data?.success) return failure(status, data);
    return {
      success: true,
      role: data.role,
      report: data.report ?? null,
      canReport: Boolean(data.canReport),
      opensAt: data.opensAt ?? null,
      fromPackage: Boolean(data.fromPackage),
    };
  }

  async report(sessionId, note = '') {
    const { ok, status, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/no-show`, {
      method: 'POST',
      body: JSON.stringify({ note: note || null }),
    });
    return ok && data?.success ? { success: true, report: data.report } : failure(status, data);
  }
}

export const SessionNoShowService = new SessionNoShowServiceClass();

export default SessionNoShowService;
