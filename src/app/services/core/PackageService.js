/**
 * PackageService — frontend. Prepaid hour packages of the student.
 * Never throws: failures come back as `{ success: false, code, status }`.
 *
 * Backend:
 *   GET  /api/packages                 the student's own packages
 *   POST /api/packages/checkout        { tutorId, courseId, hours, acceptTerms }
 *   POST /api/packages/:id/sessions    book on its hours, nothing is charged
 *   POST /api/packages/:id/refund      { refundMethod, refundMethodDetails }
 */

import { authFetch } from '../authFetch';

import { API_URL } from '@/config/api';

const failure = (status, data) => ({
  success: false,
  status,
  code: status === 429 ? 'RATE_LIMITED' : data?.error || 'INTERNAL_ERROR',
});

const post = async (path, body) => {
  const { ok, status, data } = await authFetch(`${API_URL}/packages${path}`, { method: 'POST', body: JSON.stringify(body) });
  return ok && data?.success ? data : failure(status, data);
};

class PackageServiceClass {
  async listMine() {
    const { ok, status, data } = await authFetch(`${API_URL}/packages`);
    return ok && data?.success ? { success: true, packages: data.packages ?? [] } : failure(status, data);
  }

  /** @returns {Promise<{ success: true, checkout: object } | { success: false, code: string }>} */
  startPurchase({ tutorId, courseId, hours }) {
    return post('/checkout', { tutorId, courseId, hours, acceptTerms: true });
  }

  bookSession(packageId, { startTimestamp, endTimestamp, topicsToReview, attachments = [] }) {
    return post(`/${encodeURIComponent(packageId)}/sessions`, { startTimestamp, endTimestamp, topicsToReview, attachments });
  }

  requestRefund(packageId, { refundMethod, refundMethodDetails }) {
    return post(`/${encodeURIComponent(packageId)}/refund`, { refundMethod, refundMethodDetails });
  }
}

export const PackageService = new PackageServiceClass();

export default PackageService;
