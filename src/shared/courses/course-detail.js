/**
 * What tells apart two courses with the same name ("Estática" is taught in
 * Ingeniería Civil and in Ingeniería Mecánica): "Ingeniería Civil · ICYA1116".
 * Shown under the name wherever someone chooses a course.
 *
 * A code with no number (`FISIA`, `CALCINT`) is ours, not the university's:
 * nobody would recognise it, so only the career is shown.
 *
 * @param {{ code?: string, career?: { name?: string } }} course
 * @returns {string} '' when there is nothing to say
 */
export function courseDetail(course) {
  const code = /\d/.test(course?.code ?? '') ? course.code : null;
  return [course?.career?.name, code].filter(Boolean).join(' · ');
}
