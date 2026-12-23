import { authFetch } from '../authFetch';

const pauseUrl = (courseId) => `/api/tutor/courses/${encodeURIComponent(courseId)}/pause`;

class TutorCourseServiceClass {
  /**
   * Stop offering an approved course.
   * @returns {Promise<{ ok: boolean, status: number, success?: boolean, tutorCourse?: object, code?: string }>}
   */
  async pause(courseId) {
    const { ok, status, data } = await authFetch(pauseUrl(courseId), { method: 'POST' });
    return { ok, status, ...data };
  }

  /** Offer a paused course again. Same response as `pause`. */
  async resume(courseId) {
    const { ok, status, data } = await authFetch(pauseUrl(courseId), { method: 'DELETE' });
    return { ok, status, ...data };
  }

  /**
   * What the tutor charges per hour in a course; `null` = the recommended price.
   * Same response as `pause`; `code: 'PRICE_OUT_OF_RANGE'` when it does not fit.
   */
  async setPrice(courseId, pricePerHour) {
    const { ok, status, data } = await authFetch(`/api/tutor/courses/${encodeURIComponent(courseId)}/price`, {
      method: 'PUT',
      body: JSON.stringify({ pricePerHour }),
    });
    return { ok, status, ...data };
  }
}

export const TutorCourseService = new TutorCourseServiceClass();
