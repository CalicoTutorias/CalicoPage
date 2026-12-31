import { COURSE_LEVELS, isCourseLevel } from '@/shared/payments/course-level-pricing';

/**
 * The course list of "Agendar" without React: what its URL means and in which
 * order the courses go.
 *
 * URL: `search`, `career` (code of the career, `ISIS`), `complexity` (level),
 * `sort`, `university=off` (do not put the student's university first) and `courseId` (the open course). A value nobody knows is ignored.
 */

export const DEFAULT_SORT = 'suggested';
export const SORT_MODES = [DEFAULT_SORT, 'availability', 'name', 'complexity'];

export const UNIVERSITY_OFF = 'off';

export function readListParams(searchParams) {
    const complexity = searchParams.get('complexity');
    const sort = searchParams.get('sort');
    return {
        search: (searchParams.get('search') ?? '').trim(),
        career: searchParams.get('career') || null,
        complexity: isCourseLevel(complexity) ? complexity : null,
        sort: SORT_MODES.includes(sort) ? sort : DEFAULT_SORT,
        ownUniversityFirst: searchParams.get('university') !== UNIVERSITY_OFF,
        courseId: searchParams.get('courseId') || null,
    };
}

/** `path?query` with those parameters changed; an empty value takes it out. */
export function urlWith({ pathname, search }, changes) {
    const params = new URLSearchParams(search);
    // Links from before plan F8.5 carry the tab the page no longer has.
    params.delete('tab');
    for (const [key, value] of Object.entries(changes)) {
        if (value) params.set(key, value);
        else params.delete(key);
    }
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
}

export function tutorCountOf(course) {
    return Number(course.availableTutorCount) || 0;
}

/** The careers with courses, by name: [{ code, name }]. */
export function careersOf(courses) {
    const byCode = new Map();
    for (const { career } of courses) if (career?.code) byCode.set(career.code, career);
    return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
}

export function filterCourses(courses, { career, complexity }) {
    return courses.filter((course) => (
        (!career || course.career?.code === career) && (!complexity || course.complexity === complexity)
    ));
}

const byName = (a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
const byTutors = (a, b) => tutorCountOf(b) - tutorCountOf(a);
const byLevel = (a, b) => COURSE_LEVELS.indexOf(a.complexity) - COURSE_LEVELS.indexOf(b.complexity);

/**
 * `suggested`: what can be booked today goes first and, inside it, the
 * courses taught by someone of the student's university, and then their career. So a course without tutors never pushes down one with them,
 * not even a course of the student's own career. Without either, by tutors.
 *
 * @param {{ careerId?: string|null, universityCourses?: Set<string> }} [student]
 */
export function sortCourses(courses, mode, { careerId = null, universityCourses = new Set() } = {}) {
    const own = (course) => Number(Boolean(careerId) && course.careerId === careerId);
    const nearby = (course) => Number(universityCourses.has(course.id));
    const bookable = (course) => Number(tutorCountOf(course) > 0);
    const compare = {
        suggested: (a, b) => bookable(b) - bookable(a) || nearby(b) - nearby(a) || own(b) - own(a) || byTutors(a, b) || byName(a, b),
        availability: (a, b) => byTutors(a, b) || byName(a, b),
        name: byName,
        complexity: (a, b) => byLevel(a, b) || byTutors(a, b) || byName(a, b),
    }[mode];
    return [...courses].sort(compare);
}
