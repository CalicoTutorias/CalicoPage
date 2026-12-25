import { publicFetch } from '../authFetch';

class LandingServiceClass {
  /** Real figures of the landing, or null when they could not be loaded. */
  async getStats() {
    const { ok, data } = await publicFetch('/api/landing/stats');
    return ok && data?.success ? data.stats : null;
  }
}

export const LandingService = new LandingServiceClass();
