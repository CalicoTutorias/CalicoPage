/**
 * Session chat: messages, who is reading and what an admin still has to review
 * (`session_chat_messages`, `session_chat_members`).
 */

import prisma from '../prisma';
import { withCourseLabel } from './course-label';

const PERSON = { select: { id: true, name: true } };
const MEMBER = { select: { id: true, name: true, email: true, kind: true } };
/** Flagged and nobody from Calico has looked at it. */
export const UNREVIEWED_ALERT = Object.freeze({ flags: { isEmpty: false }, reviewedAt: null });

/** Only what the chat needs: the page asks every few seconds. */
export async function findSession(sessionId) {
  return withCourseLabel(await prisma.session.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      tutorId: true,
      status: true,
      startTimestamp: true,
      endTimestamp: true,
      course: { select: { id: true, name: true } },
      tutor: MEMBER,
      participants: { select: { student: MEMBER }, orderBy: { joinedAt: 'asc' } },
    },
  }));
}

/** The newest `limit` messages, oldest first. */
export async function listMessages(sessionId, limit) {
  const rows = await prisma.sessionChatMessage.findMany({
    where: { sessionId },
    select: { id: true, body: true, senderId: true, createdAt: true, sender: PERSON },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });
  return rows.reverse();
}

/** Every message with its alerts and who reviewed them (admin only), oldest first. */
export async function listForAdmin(sessionId) {
  return prisma.sessionChatMessage.findMany({
    where: { sessionId },
    select: {
      id: true, body: true, senderId: true, flags: true, createdAt: true, reviewedAt: true, sender: PERSON, reviewedBy: PERSON,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

export async function createMessage({ sessionId, senderId, body, flags }) {
  return prisma.sessionChatMessage.create({
    data: { sessionId, senderId, body, flags },
    select: { id: true, body: true, senderId: true, createdAt: true, sender: PERSON },
  });
}

/** What someone wrote here since a date, oldest first (at most `limit`, the newest). */
export async function recentBodiesBy({ sessionId, senderId, since, limit }) {
  const rows = await prisma.sessionChatMessage.findMany({
    where: { sessionId, senderId, createdAt: { gte: since } },
    select: { body: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });
  return rows.reverse().map((r) => r.body);
}

export async function hasUnreviewedAlert(sessionId) {
  return (await prisma.sessionChatMessage.count({ where: { sessionId, ...UNREVIEWED_ALERT } })) > 0;
}

/** Marks as reviewed the alerts up to the last message the admin saw. */
export async function markReviewed({ sessionId, adminId, until, now }) {
  const { count } = await prisma.sessionChatMessage.updateMany({
    where: { sessionId, ...UNREVIEWED_ALERT, createdAt: { lte: until } },
    data: { reviewedAt: now, reviewedById: adminId },
  });
  return count;
}

// ─── Who is reading ───────────────────────────────────────────────────

/** Notes that someone has the chat open; skips the write when it was noted after `staleBefore`. */
export async function touchPresence({ sessionId, userId, now, staleBefore }) {
  const where = { sessionId_userId: { sessionId, userId } };
  const member = await prisma.sessionChatMember.findUnique({ where, select: { lastSeenAt: true } });
  if (member?.lastSeenAt && member.lastSeenAt >= staleBefore) return;
  await prisma.sessionChatMember.upsert({
    where,
    create: { sessionId, userId, lastSeenAt: now },
    update: { lastSeenAt: now },
  });
}

export async function clearPresence({ sessionId, userId }) {
  await prisma.sessionChatMember.updateMany({ where: { sessionId, userId }, data: { lastSeenAt: null } });
}

/**
 * Takes the turn to tell `userId` about a message: true only when they are not
 * reading (`presentSince`) and were not told recently (`notifiedSince`). One
 * conditional update, so two messages at once tell them once.
 */
export async function claimNotice({ sessionId, userId, now, presentSince, notifiedSince }) {
  await prisma.sessionChatMember.createMany({ data: [{ sessionId, userId }], skipDuplicates: true });
  const { count } = await prisma.sessionChatMember.updateMany({
    where: {
      sessionId,
      userId,
      AND: [
        { OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: presentSince } }] },
        { OR: [{ lastNotifiedAt: null }, { lastNotifiedAt: { lt: notifiedSince } }] },
      ],
    },
    data: { lastNotifiedAt: now },
  });
  return count > 0;
}

/** The email did not go out: the next message tries again. */
export async function releaseNotice({ sessionId, userId }) {
  await prisma.sessionChatMember.updateMany({ where: { sessionId, userId }, data: { lastNotifiedAt: null } });
}

// ─── Retention ────────────────────────────────────────────────────────

/**
 * Deletes the chats of sessions that ended before `endedBefore`. A chat stays
 * whole while it has an alert nobody reviewed or a no-show nobody decided.
 * @returns {Promise<number>} messages deleted
 */
export async function deleteEndedBefore(endedBefore) {
  const ended = { endTimestamp: { lt: endedBefore } };
  const { count } = await prisma.sessionChatMessage.deleteMany({
    where: {
      session: {
        ...ended,
        noShows: { none: { status: 'Reported' } },
        chatMessages: { none: UNREVIEWED_ALERT },
      },
    },
  });
  await prisma.sessionChatMember.deleteMany({ where: { session: { ...ended, chatMessages: { none: {} } } } });
  return count;
}
