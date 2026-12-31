import { readListParams, sortCourses } from '@/app/home/buscar-tutores/courseList';

const course = (id, availableTutorCount, careerId = 'other') => ({ id, name: id, availableTutorCount, careerId });
const ids = (courses) => courses.map(({ id }) => id).join(' ');

describe('"Para ti"', () => {
  const courses = [course('many', 9), course('career', 1, 'mine'), course('uni', 1), course('empty', 0)];

  it('puts the courses of their university before their career, and never hides one', () => {
    const student = { careerId: 'mine', universityCourses: new Set(['uni', 'empty']) };
    expect(ids(sortCourses(courses, 'suggested', student))).toBe('uni career many empty');
  });

  it('without a university it stays as it was', () => {
    expect(ids(sortCourses(courses, 'suggested', { careerId: 'mine' }))).toBe('career many uni empty');
    expect(ids(sortCourses(courses, 'suggested'))).toBe('many career uni empty');
  });
});

it('the priority is on unless the link turns it off', () => {
  expect(readListParams(new URLSearchParams()).ownUniversityFirst).toBe(true);
  expect(readListParams(new URLSearchParams('university=off')).ownUniversityFirst).toBe(false);
});
