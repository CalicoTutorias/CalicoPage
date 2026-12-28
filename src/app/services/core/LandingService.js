import { publicFetch } from '../authFetch';

class LandingServiceClass {
  /** Real figures of the landing, or null when they could not be loaded. */
  async getStats() {
    const { ok, data } = await publicFetch('/api/landing/stats');
    return ok && data?.success ? data.stats : null;
  }

  /** An hour that can be booked now, or null when there is none or it could not be loaded. */
  async getExample() {
    const { ok, data } = await publicFetch('/api/landing/example');
    return ok && data?.success ? data.example : null;
  }
}

export const LandingService = new LandingServiceClass();
