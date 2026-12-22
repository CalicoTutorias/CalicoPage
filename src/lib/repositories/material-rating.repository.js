/**
 * Material Rating Repository
 * Prisma wrappers for MaterialRating: one student's 1-5 stars for all the study
 * material of a tutoring session or of a repaso. Who may rate lives in
 * session-material.service.js and event-material.service.js.
 *
 * `target` is { sessionId } or { eventId }, never both (a CHECK enforces it).
 *
 * Models: MaterialRating
 */

import prisma from '../prisma';

function whereOf(target) {
  if (target.sessionId) return { sessionId: target.sessionId };
  if (target.eventId) return { eventId: target.eventId };
  throw new Error('material rating target needs a sessionId or an eventId');
}

function uniqueOf(target, studentId) {
  const where = whereOf(target);
  return where.sessionId
    ? { sessionId_studentId: { sessionId: where.sessionId, studentId } }
    : { eventId_studentId: { eventId: where.eventId, studentId } };
}

/** Create the student's rating, or change it. Returns the row. */
export async function upsert(target, studentId, rating) {
  const args = {
    where: uniqueOf(target, studentId),
    create: { ...whereOf(target), studentId, rating },
    update: { rating },
  };
  try {
    return await prisma.materialRating.upsert(args);
  } catch (err) {
    // Two first ratings at once: the loser's insert hits the unique index. The
    // row exists now, so the retry updates it.
    if (err?.code === 'P2002') return prisma.materialRating.upsert(args);
    throw err;
  }
}

/** The student's stars, or null when they have not rated. */
export async function findRating(target, studentId) {
  const row = await prisma.materialRating.findFirst({
    where: { ...whereOf(target), studentId },
    select: { rating: true },
  });
  return row?.rating ?? null;
}

const toSummary = (avg, count) => ({ average: avg == null ? null : Math.round(avg * 10) / 10, count });

/** { average (one decimal, null with no ratings), count } */
export async function summary(target) {
  const agg = await prisma.materialRating.aggregate({
    where: whereOf(target),
    _avg: { rating: true },
    _count: { _all: true },
  });
  return toSummary(agg._avg.rating, agg._count._all);
}

/** Map eventId -> { average, count }, only for the events that have ratings. */
export async function summariesByEvent(eventIds) {
  if (eventIds.length === 0) return new Map();
  const rows = await prisma.materialRating.groupBy({
    by: ['eventId'],
    where: { eventId: { in: eventIds } },
    _avg: { rating: true },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.eventId, toSummary(r._avg.rating, r._count._all)]));
}
