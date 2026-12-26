/**
 * The name of a course as people read it in emails, notifications and small
 * windows: its own name, plus the career only when another course is called the
 * same ("Estática (Ingeniería Civil)"). Screens where a course is chosen show
 * career and code always instead (src/shared/courses/course-detail.js).
 *
 * Repositories apply it on the way out, so whoever writes `session.course.name`
 * needs to know nothing about it. Never call it inside a transaction: it may
 * need a second connection of a pool of two.
 */
import prisma from '../prisma';
import { courseLabels } from '@/shared/courses/course-detail';

const TTL_MS = 5 * 60_000;
let cache = { labels: new Map(), expiresAt: 0 };
let loading = null;

function load() {
  loading ??= prisma.course
    .findMany({ select: { id: true, name: true, code: true, career: { select: { name: true } } } })
    .then((courses) => {
      cache = { labels: courseLabels(courses), expiresAt: Date.now() + TTL_MS };
      return cache.labels;
    })
    .finally(() => { loading = null; });
  return loading;
}

/** Labels that include every id asked for: a course created a moment ago is not in the cache. */
async function labelsFor(ids) {
  const fresh = cache.expiresAt > Date.now() && ids.every((id) => cache.labels.has(id));
  if (fresh) return cache.labels;
  try {
    return await load();
  } catch (err) {
    // A name without its career is still right; a booking must not fail for it.
    console.warn('[course-label] could not load the course names:', err.message);
    return cache.labels;
  }
}

/** @param {{ id: string, name: string }} course */
export async function courseLabel(course) {
  return (await labelsFor([course.id])).get(course.id) ?? course.name;
}

const idOf = (row) => row.course.id ?? row.courseId;

function coursesIn(row) {
  return [row, row?.session].filter((r) => r?.course && idOf(r));
}

function relabel(row, labels) {
  if (!row) return row;
  const next = { ...row };
  if (row.course && idOf(row)) next.course = { ...row.course, name: labels.get(idOf(row)) ?? row.course.name };
  if (row.session?.course) next.session = relabel(row.session, labels);
  return next;
}

/** Rows with `course` or `session.course`, their names already as people read them. */
export async function withCourseLabels(rows) {
  const ids = [...new Set(rows.flatMap(coursesIn).map(idOf))];
  if (ids.length === 0) return rows;
  const labels = await labelsFor(ids);
  return rows.map((row) => relabel(row, labels));
}

/** The same for one row, or null. */
export async function withCourseLabel(row) {
  return row ? (await withCourseLabels([row]))[0] : row;
}
