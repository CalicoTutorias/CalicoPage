import { authFetch, publicFetch } from '../authFetch';

const API_URL = '/api';

/**
 * Course catalogue for the browser. Since plan F8.5 students search courses
 * only (no tutor tab): a course's tutors come with its joint availability
 * (AvailabilityService.getCourseAvailability).
 */
export const TutorSearchService = {
  /** Every course, from a single request. `includeTest` (admins) adds the test courses. */
  getMaterias: async ({ includeTest = false } = {}) => {
    const { ok, data } = includeTest
      ? await authFetch(`${API_URL}/courses?includeTest=1`)
      : await publicFetch(`${API_URL}/courses`);
    if (!ok || !data) return [];
    return data.courses || data.materias || [];
  },
};
