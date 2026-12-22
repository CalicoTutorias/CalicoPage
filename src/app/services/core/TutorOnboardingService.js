/**
 * TutorOnboardingService — first steps of the logged-in tutor.
 */

import { authFetch } from '../authFetch';

import { API_URL as API_BASE_URL } from '@/config/api';

class TutorOnboardingServiceClass {
  /**
   * @returns {Promise<{ steps: Array<{ id: string, done: boolean }>, calendarNeedsReconnect: boolean }|null>}
   *   null when it fails: the home shows no checklist rather than a wrong one.
   */
  async getMine() {
    const { ok, data } = await authFetch(`${API_BASE_URL}/tutor/onboarding`);
    return ok && data?.success ? data.onboarding ?? null : null;
  }
}

export const TutorOnboardingService = new TutorOnboardingServiceClass();
