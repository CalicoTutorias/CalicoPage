/**
 * CalendarService
 *
 * Google Calendar integration service.
 * Uses authFetch to automatically inject the JWT token.
 * Never throws on HTTP errors — returns graceful defaults instead.
 */

import { authFetch } from '../authFetch';

import { API_URL as API_BASE_URL } from '@/config/api';

class CalendarServiceClass {
  /**
   * Get Google Calendar auth URL and redirect.
   *
   * La URL se pide a /api/calendar/auth-url con el JWT: esa ruta genera el
   * `state` CSRF y lo deja en cookie. La antigua /api/calendar/auth (redirect
   * sin autenticar) se deshabilitó y hoy responde 404, así que navegar a ella
   * mostraba un JSON de error en vez de la pantalla de Google.
   *
   * @returns {Promise<boolean>} false si no se pudo obtener la URL
   */
  async initiateAuth() {
    const data = await this.getAuthUrl();
    if (!data?.authUrl) return false;
    window.location.href = data.authUrl;
    return true;
  }

  /**
   * Get Google Calendar auth URL as JSON
   */
  async getAuthUrl(format = null) {
    const params = format ? `?format=${format}` : '';
    const { ok, data } = await authFetch(`${API_BASE_URL}/calendar/auth-url${params}`, {
      credentials: 'include',
    });
    if (ok && data) return data;
    console.error('Error getting auth URL');
    return null;
  }

  /**
   * Check calendar connection status.
   * @returns {Promise<{ connected: boolean, status: 'connected'|'not_connected'|'reauth_required'|'encryption_unavailable'|'error' }>}
   */
  async checkConnection() {
    const { ok, data } = await authFetch(`${API_BASE_URL}/calendar/check-connection`, {
      credentials: 'include',
    });
    if (ok && data) {
      return { connected: data.connected === true, status: data.status || 'not_connected' };
    }
    return { connected: false, status: 'error' };
  }

  /**
   * List connected calendars
   */
  async listCalendars() {
    const { ok, data } = await authFetch(`${API_BASE_URL}/calendar/list`, {
      credentials: 'include',
    });
    if (ok && data) return data.calendars || [];
    return [];
  }

  /**
   * List events from a calendar
   */
  async listEvents(calendarId, timeMin = null, timeMax = null) {
    const params = new URLSearchParams({ calendarId });
    if (timeMin) params.append('timeMin', timeMin);
    if (timeMax) params.append('timeMax', timeMax);

    const { ok, data } = await authFetch(
      `${API_BASE_URL}/calendar/events?${params.toString()}`,
      { credentials: 'include' }
    );
    if (ok && data) return data.events || [];
    return [];
  }

  /**
   * Create an event in a calendar
   */
  async createEvent(calendarId, eventData) {
    const body = { calendarId, ...eventData };
    const { ok, data } = await authFetch(`${API_BASE_URL}/calendar/create-event`, {
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify(body),
    });
    if (ok && data) return data.event || null;
    return null;
  }

  /**
   * Delete an event from a calendar
   */
  async deleteEvent(calendarId, eventId) {
    const params = new URLSearchParams({ calendarId, eventId });
    const { ok, data } = await authFetch(
      `${API_BASE_URL}/calendar/delete-event?${params.toString()}`,
      { method: 'DELETE', credentials: 'include' }
    );
    if (ok && data) return data;
    return null;
  }

  /**
   * Disconnect from Google Calendar
   */
  async disconnect() {
    const { ok, data } = await authFetch(`${API_BASE_URL}/calendar/disconnect`, {
      method: 'POST',
      credentials: 'include',
    });
    if (ok && data) return data;
    return null;
  }

  /**
   * Get diagnostic information about OAuth configuration
   */
  async getDiagnostics() {
    const { ok, data } = await authFetch(`${API_BASE_URL}/calendar/diagnostics`, {
      credentials: 'include',
    });
    if (ok && data) return data;
    return null;
  }

  /**
   * Save the tutor's selected Google Calendar ID.
   * @param {string} calendarId
   * @param {string} calendarName
   */
  async selectCalendar(calendarId, calendarName) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/calendar/select-calendar`, {
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ calendarId, calendarName }),
    });
    if (ok && data) return data;
    return null;
  }

  /**
   * Save the tutor's calendar sync mode.
   * @param {'available'|'busy'} mode
   */
  async setSyncMode(mode) {
    const { ok, data } = await authFetch(`${API_BASE_URL}/calendar/set-sync-mode`, {
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ mode }),
    });
    if (ok && data) return data;
    return null;
  }

  /**
   * Get the tutor's current schedule config (includes calendarSyncId and calendarSyncMode).
   */
  async getSchedule() {
    const { ok, data } = await authFetch(`${API_BASE_URL}/schedules/me`, {
      credentials: 'include',
    });
    if (ok && data) return data.schedule ?? null;
    return null;
  }
}

export const CalendarService = new CalendarServiceClass();
export default CalendarService;
