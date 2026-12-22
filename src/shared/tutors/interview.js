/**
 * What Calico asks from someone who wants to teach (plan F9.5), the same for
 * everyone. Client- and server-safe.
 *
 *   - Their university grades: a PDF or a photo, required to apply.
 *   - A video explaining a topic: required only for the hardest courses, also
 *     when an approved tutor asks for a new one. It is a link (YouTube, Drive…)
 *     kept in `tutor_courses.work_sample_url`; admins and the tutor see it.
 *
 * The grades live in the private bucket and only an admin opens them:
 *
 *   tutor-grades/{userId}/{24 hex}.{ext}
 */

/** The `courses.complexity` that needs a video. */
export const VIDEO_LEVEL = 'Challenging';

export const needsVideo = (course) => course?.complexity === VIDEO_LEVEL;

/** Any https link: people use YouTube, Drive, OneDrive, Loom… */
export function isVideoLink(value) {
  try {
    return new URL(String(value ?? '').trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Ids of the courses that need a video and do not have a valid link.
 * @param {Array<{ id: string, complexity: string }>} courses
 * @param {(courseId: string) => string|undefined} linkOf
 */
export const coursesMissingVideo = (courses, linkOf) => courses
  .filter((c) => needsVideo(c) && !isVideoLink(linkOf(c.id)))
  .map((c) => c.id);

export const GRADES_TYPES = Object.freeze({
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
});
export const GRADES_ACCEPT = Object.keys(GRADES_TYPES).join(',');
export const MAX_GRADES_SIZE = 10 * 1024 * 1024; // 10 MB

/** Why a file cannot be the grades (an error code), or null. */
export function gradesFileError({ mimeType, fileSize } = {}) {
  if (!GRADES_TYPES[mimeType]) return 'GRADES_INVALID_TYPE';
  if (!(fileSize > 0) || fileSize > MAX_GRADES_SIZE) return 'GRADES_TOO_LARGE';
  return null;
}

export const gradesFolder = (userId) => `tutor-grades/${userId}/`;

/** Is this a key the server could have generated for this person? */
export function isGradesKey(key, userId) {
  const folder = gradesFolder(userId);
  return typeof key === 'string' && key.startsWith(folder) && /^[a-f0-9]{24}\.(pdf|jpg|png)$/.test(key.slice(folder.length));
}
