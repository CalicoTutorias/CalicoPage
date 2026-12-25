/**
 * Chat of a session between its tutor and its students ("espérame 5 minutos").
 * When it opens, closes and is deleted: shared/sessions/session-chat.js.
 *
 * The page asks for new messages every few seconds; that also says who is
 * reading. Whoever is not gets an email and a notification, at most once every
 * 10 minutes per session.
 *
 * Admins read any chat. A message with a phone, WhatsApp, a link… is delivered
 * all the same, but flagged (chat-contact-detector.js): the admins are told and
 * it waits in Inicio until one of them reviews it. Its text never goes in the
 * email, which would keep the number after the chat is gone.
 */

import * as chatRepo from '../repositories/session-chat.repository';
import * as userRepo from '../repositories/user.repository';
import * as emailService from './email.service';
import * as notificationService from './notification.service';
import * as auditService from './admin-audit.service';
import { detectContact } from '@/shared/sessions/chat-contact-detector';
import {
  CHAT_MESSAGE_MAX, CHAT_NOTIFY_COOLDOWN_MINUTES, CHAT_PAGE_LIMIT, CHAT_PRESENCE_SECONDS, CHAT_RETENTION_DAYS,
  chatClosesAt, isChatOpen,
} from '@/shared/sessions/session-chat';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Presence is written at most this often, not on every poll. */
const PRESENCE_WRITE_SECONDS = 8;
/** A phone number split over several messages is looked for this far back. */
const SPLIT_NUMBER_MINUTES = 10;
const SPLIT_NUMBER_MESSAGES = 10;

/** Code → HTTP status. */
export const CHAT_ERROR_STATUS = Object.freeze({
  SESSION_NOT_FOUND: 404,
  FORBIDDEN: 403,
  CHAT_CLOSED: 409,
  EMPTY_MESSAGE: 400,
  MESSAGE_TOO_LONG: 400,
});

function chatError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

const before = (now, ms) => new Date(now.getTime() - ms);
const peopleOf = (session) => [session.tutor, ...session.participants.map((p) => p.student)];

async function loadSession(sessionId) {
  const session = await chatRepo.findSession(sessionId);
  if (!session) throw chatError('SESSION_NOT_FOUND');
  return session;
}

async function loadAsMember(sessionId, userId) {
  const session = await loadSession(sessionId);
  if (!peopleOf(session).some((person) => person.id === userId)) throw chatError('FORBIDDEN');
  return session;
}

/** Anonymous students of a manual session cannot log in: there may be nobody to talk to. */
const othersIn = (session, userId) => peopleOf(session)
  .filter((person) => person.id !== userId && person.kind === 'Registered');

const canUse = (session, userId, now) => isChatOpen(session, now) && othersIn(session, userId).length > 0;

const toMessage = (row, userId) => ({
  id: row.id,
  body: row.body,
  createdAt: row.createdAt,
  mine: row.senderId === userId,
  senderName: row.sender.name,
});

/** What tutor and students see. Once closed, the messages no longer travel. */
export async function getForSession({ sessionId, userId, now = new Date() }) {
  const session = await loadAsMember(sessionId, userId);
  if (!canUse(session, userId, now)) return { open: false, messages: [] };
  const [rows] = await Promise.all([
    chatRepo.listMessages(sessionId, CHAT_PAGE_LIMIT),
    chatRepo.touchPresence({ sessionId, userId, now, staleBefore: before(now, PRESENCE_WRITE_SECONDS * SECOND_MS) }),
  ]);
  return { open: true, closesAt: chatClosesAt(session), messages: rows.map((row) => toMessage(row, userId)) };
}

/** The page was left (e.g. for Meet): from now on this person is told by email. */
export async function leave({ sessionId, userId }) {
  await chatRepo.clearPresence({ sessionId, userId });
}

const chatLink = (sessionId) => {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  return `${baseUrl}/sessions/${encodeURIComponent(sessionId)}/detail#chat`;
};

/** Email and notification to one person who is not reading. Never throws. */
async function tellAbsent({ session, person, senderName, body, now }) {
  const key = { sessionId: session.id, userId: person.id };
  try {
    const claimed = await chatRepo.claimNotice({
      ...key,
      now,
      presentSince: before(now, CHAT_PRESENCE_SECONDS * SECOND_MS),
      notifiedSince: before(now, CHAT_NOTIFY_COOLDOWN_MINUTES * MINUTE_MS),
    });
    if (!claimed) return;
  } catch (err) {
    console.error(`[session-chat] Notice for session ${session.id} failed: ${err.message}`);
    return;
  }
  await notificationService.notifyChatMessage(person.id, { session, senderName });
  try {
    await emailService.sendSessionChatEmail(person.email, {
      senderName, courseName: session.course?.name, message: body, chatLink: chatLink(session.id),
    });
  } catch (err) {
    console.error(`[session-chat] Email for session ${session.id} failed: ${err.message}`);
    await chatRepo.releaseNotice(key).catch(() => {});
  }
}

/** One notification per chat until it is reviewed, not one per message. Never throws. */
async function alertAdmins({ session, senderName, flags }) {
  try {
    await notificationService.notifyChatAlert(await userRepo.findActiveAdminIds(), { session, senderName, flags });
  } catch (err) {
    console.error(`[session-chat] Alert for session ${session.id} failed: ${err.message}`);
  }
}

export async function send({ sessionId, userId, body, now = new Date() }) {
  const text = String(body ?? '').trim();
  if (!text) throw chatError('EMPTY_MESSAGE');
  if (text.length > CHAT_MESSAGE_MAX) throw chatError('MESSAGE_TOO_LONG');
  const session = await loadAsMember(sessionId, userId);
  if (!canUse(session, userId, now)) throw chatError('CHAT_CLOSED');

  const previous = await chatRepo.recentBodiesBy({
    sessionId, senderId: userId, since: before(now, SPLIT_NUMBER_MINUTES * MINUTE_MS), limit: SPLIT_NUMBER_MESSAGES,
  });
  const flags = detectContact(text, { previous });
  const alreadyWaiting = flags.length > 0 && await chatRepo.hasUnreviewedAlert(sessionId);
  const row = await chatRepo.createMessage({ sessionId, senderId: userId, body: text, flags });

  // Awaited: a serverless instance may stop as soon as the answer is sent.
  await Promise.all([
    ...othersIn(session, userId).map((person) => tellAbsent({
      session, person, senderName: row.sender.name, body: flags.length > 0 ? null : text, now,
    })),
    ...(flags.length > 0 && !alreadyWaiting ? [alertAdmins({ session, senderName: row.sender.name, flags })] : []),
  ]);
  return { message: toMessage(row, userId) };
}

// ─── Admins ───────────────────────────────────────────────────────────

/** The whole chat, open or closed, with its alerts. */
export async function getForAdmin(sessionId) {
  const session = await loadSession(sessionId);
  const rows = await chatRepo.listForAdmin(sessionId);
  return {
    deletesAt: new Date(new Date(session.endTimestamp).getTime() + CHAT_RETENTION_DAYS * DAY_MS),
    messages: rows.map(({ sender, senderId, ...row }) => ({
      ...row, senderName: sender.name, fromTutor: senderId === session.tutorId,
    })),
  };
}

/** @param {Date} args.until the last message the admin saw: a newer alert keeps waiting */
export async function review({ sessionId, adminId, until, request = null, now = new Date() }) {
  await loadSession(sessionId);
  const reviewed = await chatRepo.markReviewed({ sessionId, adminId, until, now });
  if (reviewed > 0) {
    await auditService.logAction({
      adminId,
      action: auditService.ADMIN_ACTIONS.SESSION_CHAT_REVIEW,
      targetType: 'Session',
      targetId: sessionId,
      payload: { reviewed },
      request,
    });
  }
  return { ...(await getForAdmin(sessionId)), reviewed };
}

/** Daily cron: deletes the chats past their retention. Never throws. */
export async function pruneChats({ now = new Date() } = {}) {
  try {
    return { deleted: await chatRepo.deleteEndedBefore(before(now, CHAT_RETENTION_DAYS * DAY_MS)) };
  } catch (err) {
    console.error('[session-chat] Prune failed:', err?.message);
    return { deleted: 0, failed: true };
  }
}
