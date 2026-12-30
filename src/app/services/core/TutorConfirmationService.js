/**
 * TutorConfirmationService — frontend
 *
 * The tutor's answer to a paid session from the link of the email, and booking a
 * declined one again. Nothing throws: failures come back as
 * `{ success: false, code }`, with the server's code for the UI to translate.
 * From the app the tutor answers with TutoringSessionService.
 *
 * Backend:
 *   GET  /api/session-responses/:token
 *   POST /api/session-responses/:token   { answer, reason }
 *   GET  /api/sessions/:id/rebook
 *   POST /api/sessions/:id/rebook        { tutorId, startTimestamp }
 */

import { authFetch } from '../authFetch';
import { API_URL } from '@/config/api';

/** Without authFetch: the signed link is the credential, and there may be no login. */
async function publicFetch(url, options = {}) {
  try {
    const response = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...options });
    return { ok: response.ok, status: response.status, data: await response.json().catch(() => null) };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

const failure = ({ status, data }) => ({
  success: false,
  code: data?.code || (status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR'),
  rebookedToId: data?.rebookedToId ?? null,
});

const responseUrl = (token) => `${API_URL}/session-responses/${encodeURIComponent(token)}`;
const rebookUrl = (sessionId) => `${API_URL}/sessions/${encodeURIComponent(sessionId)}/rebook`;

class TutorConfirmationServiceClass {
  async preview(token) {
    const res = await publicFetch(responseUrl(token));
    return res.ok && res.data?.success ? { success: true, view: res.data.view } : failure(res);
  }

  /** @returns {Promise<{ success: boolean, view?: object, changed?: boolean, code?: string }>} */
  async answer(token, { answer, reason = '' }) {
    const res = await publicFetch(responseUrl(token), { method: 'POST', body: JSON.stringify({ answer, reason }) });
    return res.ok && res.data?.success ? { success: true, view: res.data.view, changed: res.data.changed } : failure(res);
  }

  async rebookOptions(sessionId) {
    const res = await authFetch(rebookUrl(sessionId));
    return res.ok && res.data?.success ? res.data : failure(res);
  }

  async rebook(sessionId, { tutorId, startTimestamp }) {
    const res = await authFetch(rebookUrl(sessionId), { method: 'POST', body: JSON.stringify({ tutorId, startTimestamp }) });
    return res.ok && res.data?.success ? { success: true, session: res.data.session } : failure(res);
  }
}

export const TutorConfirmationService = new TutorConfirmationServiceClass();
