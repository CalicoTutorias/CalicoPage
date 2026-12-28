/**
 * ReviewService — frontend. The rating a tutor received.
 *
 * Backend: GET /api/tutors/:id/reviews
 */

import { authFetch } from '../authFetch';

import { API_URL } from '@/config/api';

class ReviewServiceClass {
  /**
   * Average and number of the reviews received in some Bogotá days ('YYYY-MM-DD',
   * `to` exclusive). Never throws.
   * @returns {Promise<{ success: true, average: number|null, total: number } | { success: false }>}
   */
  async getRating(tutorId, { from, to, courseId } = {}) {
    const params = new URLSearchParams({ pageSize: '1' });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (courseId) params.set('courseId', courseId);
    const { ok, data } = await authFetch(`${API_URL}/tutors/${encodeURIComponent(tutorId)}/reviews?${params}`);
    return ok && data?.success
      ? { success: true, average: data.average ?? null, total: data.pagination?.total ?? 0 }
      : { success: false };
  }
}

export const ReviewService = new ReviewServiceClass();
