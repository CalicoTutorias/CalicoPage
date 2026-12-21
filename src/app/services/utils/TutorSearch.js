import { normalizeText } from './normalizeText';

// Cada materia de un tutor llega como { course: { name, code, aliases } }
// desde /api/users/tutors; se aceptan también la forma plana y el texto suelto
// que usaban versiones viejas del listado.
function courseOf(entry) {
  if (typeof entry === 'string') return { name: entry, code: '', aliases: [] };
  const course = entry?.course ?? entry ?? {};
  return {
    name: course.name ?? course.nombre ?? '',
    code: course.code ?? course.codigo ?? '',
    aliases: Array.isArray(course.aliases) ? course.aliases : [],
  };
}

function tutorCourses(tutor) {
  const list = tutor?.tutorProfile?.tutorCourses;
  if (Array.isArray(list)) return list.map(courseOf);
  if (typeof list === 'string') return [courseOf(list)];
  return [];
}

// 0 = dicta una materia cuyo código o sigla ES lo buscado ("IP", "EDA",
// "ISIS1221"); 1 = el texto aparece en su nombre o en el de una materia;
// null = no coincide.
function matchRank(tutor, q) {
  const courses = tutorCourses(tutor);
  const exact = courses.some(
    (c) => normalizeText(c.code) === q || c.aliases.some((a) => normalizeText(a) === q),
  );
  if (exact) return 0;
  const partial =
    normalizeText(tutor?.name).includes(q) ||
    courses.some(
      (c) =>
        normalizeText(c.name).includes(q) ||
        normalizeText(c.code).includes(q) ||
        c.aliases.some((a) => normalizeText(a).includes(q)),
    );
  return partial ? 1 : null;
}

/**
 * Tutores cuyo nombre, o alguna de cuyas materias (nombre, código o sigla),
 * contiene el texto buscado, sin distinguir mayúsculas ni tildes. Primero van
 * los que dictan la materia cuya sigla o código es exactamente lo buscado;
 * dentro de cada grupo se respeta el orden recibido.
 */
export function filterTutorsByQuery(tutors, query) {
  const list = Array.isArray(tutors) ? tutors : [];
  const q = normalizeText(query);
  if (!q) return list;
  const exact = [];
  const partial = [];
  for (const tutor of list) {
    const rank = matchRank(tutor, q);
    if (rank === 0) exact.push(tutor);
    else if (rank === 1) partial.push(tutor);
  }
  return [...exact, ...partial];
}
