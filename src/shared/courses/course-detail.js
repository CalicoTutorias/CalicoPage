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

const sameName = (name) => String(name ?? '').trim().toLowerCase();

/**
 * The name of each course where there is no room for a second line: with its
 * career only when another course is called the same. Two of one career are told
 * apart by the code too.
 *
 * @param {Array<{ id: string, name: string, code?: string, career?: { name?: string } }>} courses the whole catalogue
 * @returns {Map<string, string>} course id → name to show
 */
export function courseLabels(courses) {
  const groups = new Map();
  for (const course of courses) {
    const key = sameName(course.name);
    groups.set(key, [...(groups.get(key) ?? []), course]);
  }
  const labels = new Map();
  for (const group of groups.values()) {
    for (const course of group) {
      const twins = group.filter((c) => c.career?.name === course.career?.name);
      const extra = twins.length > 1 ? courseDetail(course) : course.career?.name;
      labels.set(course.id, group.length > 1 && extra ? `${course.name.trim()} (${extra})` : course.name);
    }
  }
  return labels;
}
