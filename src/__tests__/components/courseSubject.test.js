import { courseSubject } from '@/app/components/CourseArt/courseSubject';

it.each([
  [{ name: 'Cálculo Vectorial', code: 'MATE1207' }, 'math'],
  [{ name: 'Probabilidad y Estadística', code: 'IIND2106' }, 'statistics'],
  [{ name: 'Fundamentos de Bases de Datos', code: 'ISIS1511' }, 'data'],
  [{ name: 'Ciberseguridad', code: 'ISIS3311' }, 'code'],
  [{ name: 'Física 1' }, 'physics'],
  [{ name: 'Algo nuevo', code: 'XXXX1' }, 'general'],
  [undefined, 'general'],
])('%j se dibuja como %s', (course, subject) => {
  expect(courseSubject(course)).toBe(subject);
});
