/**
 * EventService — frontend
 *
 * Public event listing/detail, registration, checkout, cancellation, survey,
 * and the "my events" / tutor views. Every method resolves to
 * `{ success, ...data, error?, status? }` and never throws.
 *
 * Backend: /api/events, /api/events/past, /api/events/:slug/{results,register,checkout,cancel-registration,survey,attendance,materials,materials/rating},
 *          /api/payments/confirm-payment, /api/me/events, /api/me/pending-feedback,
 *          /api/tutor/events
 */

import { authFetch, publicFetch } from '../authFetch';

import { API_URL as API_BASE_URL } from '@/config/api';

const post = (url, body) => authFetch(url, { method: 'POST', body: JSON.stringify(body ?? {}) });

/** Map a fetch result to `{ success, ...picked fields }` or an error shape. */
function shape({ ok, status, data }, fields = []) {
  if (ok && data?.success) {
    const out = { success: true };
    for (const f of fields) out[f] = data[f];
    return out;
  }
  return {
    success: false,
    error: data?.error || null,
    code: data?.code,
    rule: data?.rule,
    field: data?.field,
    status,
  };
}

class EventServiceClass {
  async listPublic() {
    return shape(await publicFetch(`${API_BASE_URL}/events`), ['events']);
  }

  /** Past events with their results (sign-ups, attendance, rating), one page at a time. */
  async listPast(page = 1) {
    return shape(await publicFetch(`${API_BASE_URL}/events/past?page=${page}`), ['events', 'total', 'hasMore']);
  }

  /** Results and public comments of an event that is over. */
  async getResults(slug, page = 1) {
    return shape(
      await publicFetch(`${API_BASE_URL}/events/${encodeURIComponent(slug)}/results?page=${page}`),
      ['ended', 'results', 'comments', 'totalComments', 'hasMore'],
    );
  }

  async getBySlug(slug) {
    return shape(await authFetch(`${API_BASE_URL}/events/${encodeURIComponent(slug)}`), [
      'event',
      'myRegistration',
    ]);
  }

  async register(slug, { source, marketingOptIn } = {}) {
    return shape(
      await post(`${API_BASE_URL}/events/${encodeURIComponent(slug)}/register`, { source, marketingOptIn }),
      ['registration'],
    );
  }

  async startCheckout(slug, { source, marketingOptIn } = {}) {
    return shape(
      await post(`${API_BASE_URL}/events/${encodeURIComponent(slug)}/checkout`, { source, marketingOptIn }),
      ['checkout'],
    );
  }

  async confirmPayment({ reference, transactionId }) {
    return shape(
      await post(`${API_BASE_URL}/payments/confirm-payment`, {
        reference,
        transactionData: { id: transactionId },
      }),
      ['result'],
    );
  }

  async cancelRegistration(slug, { refundMethod, refundMethodDetails } = {}) {
    return shape(
      await post(`${API_BASE_URL}/events/${encodeURIComponent(slug)}/cancel-registration`, {
        refundMethod,
        refundMethodDetails,
      }),
      ['refundable'],
    );
  }

  async submitSurvey(slug, payload) {
    return shape(await post(`${API_BASE_URL}/events/${encodeURIComponent(slug)}/survey`, payload));
  }

  /** Join an event that already took place through its private attendance link. */
  async claimAttendance(slug, code) {
    return shape(await post(`${API_BASE_URL}/events/${encodeURIComponent(slug)}/attendance`, { code }));
  }

  /** Study material (Confirmed + survey answered; otherwise 403 MATERIALS_LOCKED). */
  async listMaterials(slug) {
    return shape(await authFetch(`${API_BASE_URL}/events/${encodeURIComponent(slug)}/materials`), ['materials', 'myRating']);
  }

  /** The student's 1-5 stars for all the event's material. */
  async rateMaterials(slug, rating) {
    return shape(
      await authFetch(`${API_BASE_URL}/events/${encodeURIComponent(slug)}/materials/rating`, {
        method: 'PUT',
        body: JSON.stringify({ rating }),
      }),
      ['rating'],
    );
  }

  /** A short-lived download URL for one material file. */
  async getMaterialDownloadUrl(slug, materialId) {
    return shape(
      await authFetch(
        `${API_BASE_URL}/events/${encodeURIComponent(slug)}/materials/${encodeURIComponent(materialId)}/download`,
      ),
      ['url', 'fileName'],
    );
  }

  async getMyEvents() {
    return shape(await authFetch(`${API_BASE_URL}/me/events`), ['registrations']);
  }

  async getPendingFeedback() {
    return shape(await authFetch(`${API_BASE_URL}/me/pending-feedback`), ['item']);
  }

  async getTutorEvents() {
    return shape(await authFetch(`${API_BASE_URL}/tutor/events`), ['events']);
  }
}

export const EventService = new EventServiceClass();
export default EventService;
