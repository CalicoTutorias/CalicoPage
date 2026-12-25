/**
 * SessionChatService — frontend
 *
 * Chat of a session between its tutor and its students. Every call goes through
 * authFetch and never throws: failures come back as `{ success: false, code }`.
 *
 * Backend:
 *   GET    /api/sessions/:id/chat            { open, closesAt, messages }
 *   POST   /api/sessions/:id/chat            { body }
 *   DELETE /api/sessions/:id/chat/presence   the page was left
 */

import { authFetch } from '../authFetch';

import { API_URL as API_BASE_URL } from '@/config/api';

const failure = (status, data) => ({
  success: false,
  code: status === 429 ? 'RATE_LIMITED' : data?.error || 'INTERNAL_ERROR',
});

class SessionChatServiceClass {
  async getForSession(sessionId) {
    const { ok, status, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/chat`);
    if (!ok || !data?.success) return failure(status, data);
    return { success: true, open: Boolean(data.open), closesAt: data.closesAt ?? null, messages: data.messages ?? [] };
  }

  async send(sessionId, body) {
    const { ok, status, data } = await authFetch(`${API_BASE_URL}/sessions/${sessionId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
    if (!ok || !data?.success) return failure(status, data);
    return { success: true, message: data.message };
  }

  /** `keepalive`: the request survives the page being closed. */
  async leave(sessionId) {
    await authFetch(`${API_BASE_URL}/sessions/${sessionId}/chat/presence`, { method: 'DELETE', keepalive: true });
  }
}

export const SessionChatService = new SessionChatServiceClass();

export default SessionChatService;
