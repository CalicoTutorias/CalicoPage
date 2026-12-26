import { courseDetail } from '@/shared/courses/course-detail';

it.each([
  ['the career and the code', { code: 'ICYA1116', career: { name: 'Ingeniería Civil' } }, 'Ingeniería Civil · ICYA1116'],
  ['only the career when the code is ours', { code: 'FISIA', career: { name: 'Física' } }, 'Física'],
  ['only the code when the career did not load', { code: 'ICYA1116' }, 'ICYA1116'],
  ['nothing without a course', null, ''],
])('test_should_say_%s', (_what, course, expected) => {
  expect(courseDetail(course)).toBe(expected);
});
