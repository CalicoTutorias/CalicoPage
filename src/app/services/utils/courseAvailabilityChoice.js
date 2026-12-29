/**
 * What the student had chosen in a course's calendar (day, length or hours of a package, order),
 * kept for this browser tab: opening a tutor's profile and coming back
 * must not start over. Storage can be blocked; then it simply starts clean.
 */

const KEY = 'calico_course_availability_choice';

export function readCourseChoice(courseId) {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY));
    return saved && saved.courseId === courseId ? saved : null;
  } catch {
    return null;
  }
}

export function saveCourseChoice(courseId, choice) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...choice, courseId }));
  } catch {
    // Private mode or storage blocked: nothing to keep.
  }
}
