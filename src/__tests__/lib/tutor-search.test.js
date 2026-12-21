/**
 * Búsqueda en la pestaña de tutores: por nombre del tutor y por nombre,
 * código o sigla de las materias que dicta. Los datos tienen la forma de
 * /api/users/tutors (LISTED_TUTOR_SELECT): cada materia en
 * tutorProfile.tutorCourses[].course.
 */

import { filterTutorsByQuery } from '@/app/services/utils/TutorSearch';

const IP = { name: 'Introducción a la Programación', code: 'ISIS1221', aliases: ['IP'] };
const EDA = { name: 'Estructuras de Datos y Algoritmos', code: 'ISIS1225', aliases: ['EDA'] };
const PRINCIPIOS = { name: 'Principios de Optimización y Simulación', code: 'ADMI2558', aliases: [] };
const CALCULO = { name: 'Cálculo Diferencial', code: 'MATE1203', aliases: [] };

const tutor = (id, name, ...courses) => ({
  id,
  name,
  tutorProfile: { tutorCourses: courses.map((course) => ({ courseId: course.code, course })) },
});

const ana = tutor('ana', 'Ana Gómez', CALCULO);
const felipe = tutor('felipe', 'Felipe Rueda', CALCULO);
const laura = tutor('laura', 'Laura Pineda', PRINCIPIOS);
const juan = tutor('juan', 'Juan Pérez', IP, EDA);
const all = [ana, felipe, laura, juan];

const ids = (list) => list.map((t) => t.id);

describe('filterTutorsByQuery', () => {
  it('finds the tutors of a course by its acronym, first', () => {
    // "ip" también aparece en "Felipe" y en "Principios": salen, pero después.
    expect(ids(filterTutorsByQuery(all, 'IP'))).toEqual(['juan', 'felipe', 'laura']);
  });

  it('acronyms ignore case and accents', () => {
    expect(ids(filterTutorsByQuery(all, 'eda'))[0]).toBe('juan');
    expect(ids(filterTutorsByQuery(all, ' EDA '))[0]).toBe('juan');
  });

  it('finds by course code', () => {
    expect(ids(filterTutorsByQuery(all, 'isis1225'))).toEqual(['juan']);
    expect(ids(filterTutorsByQuery(all, 'MATE'))).toEqual(['ana', 'felipe']);
  });

  it('finds by course name without accents', () => {
    expect(ids(filterTutorsByQuery(all, 'calculo'))).toEqual(['ana', 'felipe']);
    expect(ids(filterTutorsByQuery(all, 'programacion'))).toEqual(['juan']);
  });

  it('finds by tutor name', () => {
    expect(ids(filterTutorsByQuery(all, 'gomez'))).toEqual(['ana']);
  });

  it('returns everyone for an empty query and nobody when nothing matches', () => {
    expect(filterTutorsByQuery(all, '')).toBe(all);
    expect(filterTutorsByQuery(all, '   ')).toBe(all);
    expect(filterTutorsByQuery(all, 'zzz')).toEqual([]);
  });

  it('accepts the flat and plain-text course shapes of older listings', () => {
    const flat = { id: 'flat', name: 'X', tutorProfile: { tutorCourses: [{ nombre: 'Física 1', codigo: 'FISI1018' }] } };
    const text = { id: 'text', name: 'Y', tutorProfile: { tutorCourses: 'Química' } };
    const none = { id: 'none', name: 'Z' };
    expect(ids(filterTutorsByQuery([flat, text, none], 'fisi1018'))).toEqual(['flat']);
    expect(ids(filterTutorsByQuery([flat, text, none], 'quimica'))).toEqual(['text']);
  });
});
