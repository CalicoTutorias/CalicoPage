import { courseDetail, courseLabels } from '@/shared/courses/course-detail';

it.each([
  ['the career and the code', { code: 'ICYA1116', career: { name: 'Ingeniería Civil' } }, 'Ingeniería Civil · ICYA1116'],
  ['only the career when the code is ours', { code: 'FISIA', career: { name: 'Física' } }, 'Física'],
  ['only the code when the career did not load', { code: 'ICYA1116' }, 'ICYA1116'],
  ['nothing without a course', null, ''],
])('test_should_say_%s', (_what, course, expected) => {
  expect(courseDetail(course)).toBe(expected);
});

describe('courseLabels', () => {
  const course = (id, name, career, code) => ({ id, name, code, career: { name: career } });

  it('test_should_add_the_career_only_to_repeated_names', () => {
    const labels = courseLabels([
      course('a', 'Estática', 'Ingeniería Civil', 'ICYA1116'),
      course('b', 'estática ', 'Ingeniería Mecánica', 'IMEC1543'),
      course('c', 'Precálculo', 'Matemáticas', 'MATE1201'),
    ]);
    expect(labels.get('a')).toBe('Estática (Ingeniería Civil)');
    expect(labels.get('b')).toBe('estática (Ingeniería Mecánica)');
    expect(labels.get('c')).toBe('Precálculo');
  });

  it('test_should_add_the_code_too_when_both_are_of_one_career', () => {
    const labels = courseLabels([
      course('a', 'Física', 'Física', 'FISI1018'), course('b', 'Física', 'Física', 'FISI1028'),
    ]);
    expect(labels.get('a')).toBe('Física (Física · FISI1018)');
  });
});
