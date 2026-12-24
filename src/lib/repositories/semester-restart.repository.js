/**
 * Semester Restart Repository (plan F9.8): the restarts an admin has made and
 * what each tutor has checked off since the last one.
 */

import prisma from '../prisma';
import { ONBOARDING_CHECKS, checksDoneSince } from '@/shared/tutors/onboarding';

/** Any constant: two admins pressing the button at once wait for each other. */
const RESTART_LOCK = 20261231;

/** @returns {Promise<Date|null>} null when no semester has been restarted yet */
export async function findLastRestartAt() {
  const last = await prisma.semesterRestart.findFirst({
    orderBy: { createdAt: 'desc' }, select: { createdAt: true },
  });
  return last?.createdAt ?? null;
}

/** The last restart as the admin sees it, without the backup. */
export async function findLastRestart() {
  return prisma.semesterRestart.findFirst({
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true, tutorCount: true, blockCount: true, createdBy: { select: { name: true } } },
  });
}

/** Approved tutors with published hours, and how many blocks a restart deletes. */
export async function countPublishedHours() {
  const rows = await prisma.availability.groupBy({
    by: ['userId'], where: { user: { isTutorApproved: true } }, _count: { _all: true },
  });
  return { tutors: rows.length, blocks: rows.reduce((sum, r) => sum + r._count._all, 0) };
}

/**
 * Which of these tutors still have a video or the rules to check off since the
 * last restart. Nobody, until the first restart.
 * @param {string[]} userIds
 * @returns {Promise<Set<string>>}
 */
export async function findTutorsWithPendingChecks(userIds) {
  const restartedAt = await findLastRestartAt();
  if (!restartedAt) return new Set();

  const rows = await prisma.tutorOnboardingCheck.findMany({
    where: { userId: { in: userIds }, item: { in: [...ONBOARDING_CHECKS] }, doneAt: { gte: restartedAt } },
    select: { userId: true, item: true, doneAt: true },
  });
  return new Set(userIds.filter((id) => {
    const done = checksDoneSince(rows.filter((r) => r.userId === id), restartedAt);
    return Object.values(done).some((isDone) => !isDone);
  }));
}

export async function saveCheck(userId, item, doneAt = new Date()) {
  await prisma.tutorOnboardingCheck.upsert({
    where: { userId_item: { userId, item } },
    create: { userId, item, doneAt },
    update: { doneAt },
  });
}

/**
 * Deletes the published hours of every approved tutor, suspended ones too, and
 * records the restart with a copy of what it deleted. All or nothing. Sessions
 * already booked, preferences and calendar connections are not touched.
 *
 * @param {{ adminId: string, notSince: Date }} args `notSince`: refuses (null)
 *   when there is already a restart from then on.
 */
export async function restart({ adminId, notSince }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RESTART_LOCK})`;
    const recent = await tx.semesterRestart.findFirst({
      where: { createdAt: { gte: notSince } }, select: { id: true },
    });
    if (recent) return null;

    const tutors = await tx.user.findMany({
      where: { isTutorApproved: true }, select: { id: true, isActive: true },
    });
    const blocks = await tx.availability.findMany({ where: { user: { isTutorApproved: true } } });
    await tx.availability.deleteMany({ where: { id: { in: blocks.map((b) => b.id) } } });
    const { id, createdAt } = await tx.semesterRestart.create({
      data: {
        createdById: adminId,
        tutorCount: tutors.length,
        blockCount: blocks.length,
        backup: JSON.parse(JSON.stringify(blocks)),
      },
      select: { id: true, createdAt: true },
    });
    return {
      id, createdAt, tutorCount: tutors.length, blockCount: blocks.length,
      activeTutorIds: tutors.filter((u) => u.isActive).map((u) => u.id),
    };
  }, { timeout: 20_000 });
}
