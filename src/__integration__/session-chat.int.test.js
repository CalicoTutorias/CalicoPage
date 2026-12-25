/**
 * Chat of a session, end to end against a real Postgres. What must hold:
 *   - only its tutor and students read and write it, from the confirmation
 *     until 48 hours after the end; admins read it always;
 *   - whoever is not reading gets one email every 10 minutes at most, never
 *     with the text of a flagged message;
 *   - a contact is delivered but alerts the admins until one reviews it;
 *   - it is deleted 30 days after the session, unless something is pending.
 *
 * Real route handlers, JWTs, services, repositories and Prisma. Replaced: Brevo.
 */
import prisma from '@/lib/prisma';
import * as emailService from '@/lib/services/email.service';
import { getForSession, pruneChats, send } from '@/lib/services/session-chat.service';
import { getInbox } from '@/lib/services/admin-inbox.service';
import { listSessions } from '@/lib/services/admin-sessions.service';
import { GET as readRoute, POST as sendRoute } from '@/app/api/sessions/[id]/chat/route';
import { DELETE as leaveRoute } from '@/app/api/sessions/[id]/chat/presence/route';
import { GET as adminReadRoute } from '@/app/api/admin/sessions/[id]/chat/route';
import { POST as reviewRoute } from '@/app/api/admin/sessions/[id]/chat/review/route';
import { resetSessionData, createUser, createCourse, createTutor, authHeaders } from './helpers/factory';

jest.mock('@/lib/services/email.service');

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function request(method, { user = null, body } = {}) {
  return new Request('http://localhost/api/test', {
    method,
    headers: { 'content-type': 'application/json', ...(user ? authHeaders(user) : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function call(handler, req, id) {
  const res = await handler(req, { params: Promise.resolve({ id }) });
  return { status: res.status, body: await res.json() };
}
const api = {
  read: (user, id) => call(readRoute, request('GET', { user }), id),
  send: (user, id, body) => call(sendRoute, request('POST', { user, body: { body } }), id),
  leave: (user, id) => call(leaveRoute, request('DELETE', { user }), id),
  adminRead: (user, id) => call(adminReadRoute, request('GET', { user }), id),
  review: (user, id, until) => call(reviewRoute, request('POST', { user, body: { until } }), id),
};

/** A one-hour session that starts in `startsIn` ms. */
async function scenario({ startsIn = 10 * MINUTE, status = 'Accepted', guests = 0 } = {}) {
  const [tutor, course, student, admin] = await Promise.all([
    createTutor(), createCourse(), createUser({ name: 'Sara' }), createUser({ role: 'ADMIN' }),
  ]);
  const others = await Promise.all(Array.from({ length: guests }, () => createUser()));
  const start = new Date(Date.now() + startsIn);
  const session = await prisma.session.create({
    data: {
      courseId: course.id,
      tutorId: tutor.id,
      sessionType: guests ? 'Group' : 'Individual',
      maxCapacity: guests + 1,
      startTimestamp: start,
      endTimestamp: new Date(start.getTime() + HOUR),
      status,
      locationType: 'Virtual',
      participants: { create: [student, ...others].map((u) => ({ studentId: u.id })) },
    },
  });
  return { tutor, student, admin, guests: others, session, id: session.id };
}

const bell = (userId, type) => prisma.notification.count({ where: { userId, type } });

beforeEach(async () => {
  jest.clearAllMocks();
  emailService.sendSessionChatEmail.mockResolvedValue({ success: true });
  await resetSessionData();
  await prisma.user.updateMany({ where: { role: 'ADMIN' }, data: { isActive: false } });
});
afterAll(() => prisma.$disconnect());

describe('who can use it, and when', () => {
  it('tutor and student read the same conversation, each with their own side', async () => {
    const { tutor, student, id } = await scenario();
    expect((await api.send(tutor, id, '  Espérame 5 minutos ')).status).toBe(201);
    await api.send(student, id, 'Listo, sin afán');

    const seen = await api.read(student, id);
    expect(seen.body).toMatchObject({ success: true, open: true });
    expect(seen.body.messages.map((m) => [m.body, m.mine])).toEqual([['Espérame 5 minutos', false], ['Listo, sin afán', true]]);
    expect(Object.keys(seen.body.messages[0]).sort()).toEqual(['body', 'createdAt', 'id', 'mine', 'senderName']);
  });

  it('refuses strangers, even admins, and anonymous requests', async () => {
    const { admin, id } = await scenario();
    const stranger = await createUser();
    for (const user of [stranger, admin]) {
      expect((await api.read(user, id)).status).toBe(403);
      expect((await api.send(user, id, 'hola')).status).toBe(403);
    }
    expect((await api.read(null, id)).status).toBe(401);
    expect((await api.adminRead(stranger, id)).status).toBe(403);
    expect(await prisma.sessionChatMessage.count()).toBe(0);
  });

  it.each([
    ['still to be confirmed', { status: 'Pending' }],
    ['canceled', { status: 'Canceled' }],
    ['ended 49 hours ago', { startsIn: -50 * HOUR, status: 'Completed' }],
  ])('is closed when the session is %s', async (_name, options) => {
    const { tutor, id } = await scenario(options);
    expect((await api.read(tutor, id)).body).toMatchObject({ open: false, messages: [] });
    expect(await api.send(tutor, id, 'hola')).toMatchObject({ status: 409, body: { error: 'CHAT_CLOSED' } });
  });

  it('stays open after the session and then hides the messages, but not from admins', async () => {
    const { tutor, admin, session, id } = await scenario({ startsIn: -2 * HOUR, status: 'Completed' });
    await api.send(tutor, id, 'Gracias por venir');
    const later = new Date(session.endTimestamp.getTime() + 48 * HOUR + MINUTE);
    expect(await getForSession({ sessionId: id, userId: tutor.id, now: later })).toEqual({ open: false, messages: [] });
    expect((await api.adminRead(admin, id)).body.messages).toHaveLength(1);
  });

  it('refuses empty and too long messages', async () => {
    const { tutor, id } = await scenario();
    expect((await api.send(tutor, id, '   ')).body.error).toBe('EMPTY_MESSAGE');
    expect((await api.send(tutor, id, 'a'.repeat(501))).body.error).toBe('MESSAGE_TOO_LONG');
    expect((await api.send(tutor, id, 'a'.repeat(5000))).body.error).toBe('MESSAGE_TOO_LONG');
  });
});

describe('telling whoever is not reading', () => {
  it('emails with the message, once every 10 minutes', async () => {
    const { tutor, student, id } = await scenario();
    const now = new Date();
    await send({ sessionId: id, userId: tutor.id, body: 'Espérame 5 minutos', now });
    await send({ sessionId: id, userId: tutor.id, body: 'Ya casi', now: new Date(now.getTime() + MINUTE) });
    expect(emailService.sendSessionChatEmail).toHaveBeenCalledTimes(1);
    expect(emailService.sendSessionChatEmail).toHaveBeenCalledWith(student.email, expect.objectContaining({
      message: 'Espérame 5 minutos', chatLink: expect.stringContaining(`/sessions/${id}/detail#chat`),
    }));
    expect(await bell(student.id, 'session_chat_message')).toBe(1);

    await send({ sessionId: id, userId: tutor.id, body: '¿Sigues ahí?', now: new Date(now.getTime() + 11 * MINUTE) });
    expect(emailService.sendSessionChatEmail).toHaveBeenCalledTimes(2);
  });

  it('does not email someone with the chat open, and does as soon as they leave', async () => {
    const { tutor, student, id } = await scenario();
    await api.read(student, id);
    await api.send(tutor, id, 'Espérame 5 minutos');
    expect(emailService.sendSessionChatEmail).not.toHaveBeenCalled();

    await api.leave(student, id);
    await api.send(tutor, id, 'Ya entro');
    expect(emailService.sendSessionChatEmail).toHaveBeenCalledTimes(1);
  });

  it('two messages at once send one email; a failed email is tried again', async () => {
    const { tutor, id } = await scenario();
    emailService.sendSessionChatEmail.mockRejectedValueOnce(new Error('Brevo down'));
    expect((await api.send(tutor, id, 'uno')).status).toBe(201);
    await Promise.all([api.send(tutor, id, 'hola'), api.send(tutor, id, 'buenas')]);
    expect(emailService.sendSessionChatEmail).toHaveBeenCalledTimes(2);
  });

  it('a group: everyone but the sender hears', async () => {
    const { tutor, student, guests, id } = await scenario({ guests: 2 });
    await api.send(student, id, 'Vamos tarde');
    expect(emailService.sendSessionChatEmail.mock.calls.map(([to]) => to).sort())
      .toEqual([tutor, ...guests].map((u) => u.email).sort());
  });

  it('an anonymous student cannot log in: there is no chat and no email', async () => {
    const { tutor, student, id } = await scenario();
    await prisma.user.update({ where: { id: student.id }, data: { kind: 'ExternalTemporary' } });
    expect((await api.read(tutor, id)).body.open).toBe(false);
    expect((await api.send(tutor, id, 'hola')).status).toBe(409);
  });
});

describe('alerts', () => {
  const alerts = async () => (await getInbox()).items.find((i) => i.key === 'chatAlerts');

  it('delivers the message, tells the admins once and keeps the number out of the email', async () => {
    const { tutor, student, admin, id } = await scenario();
    const sent = await api.send(tutor, id, 'Mi WA es 300 123 4567');
    expect(sent.status).toBe(201);
    expect(sent.body.message).not.toHaveProperty('flags');
    await api.send(tutor, id, 'o por Nequi');

    expect((await api.read(student, id)).body.messages).toHaveLength(2);
    expect(emailService.sendSessionChatEmail).toHaveBeenCalledWith(student.email, expect.objectContaining({ message: null }));
    expect(await bell(admin.id, 'session_chat_alert')).toBe(1);
    expect(await alerts()).toMatchObject({ count: 2, severity: 'high' });
    expect((await listSessions({ chatAlert: true })).items).toEqual([expect.objectContaining({ id, chatAlert: true })]);
    expect((await api.adminRead(admin, id)).body.messages.map((m) => m.flags)).toEqual([['phone', 'whatsapp'], ['payment']]);
  });

  it('notices a number split over several messages', async () => {
    const { tutor, admin, id } = await scenario();
    for (const piece of ['300', '123', '4567']) await api.send(tutor, id, piece);
    expect((await api.adminRead(admin, id)).body.messages.map((m) => m.flags)).toEqual([[], [], ['phone']]);
  });

  it('reviewing clears what the admin saw, not what arrived later', async () => {
    const { tutor, admin, id } = await scenario();
    await api.send(tutor, id, 'escríbeme al wpp');
    const { messages } = (await api.adminRead(admin, id)).body;
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    await api.send(tutor, id, 'o a mi insta');

    expect((await api.review(tutor, id, messages.at(-1).createdAt)).status).toBe(403);
    const done = await api.review(admin, id, messages.at(-1).createdAt);
    expect(done.body).toMatchObject({ success: true, reviewed: 1 });
    expect(done.body.messages.map((m) => Boolean(m.reviewedAt))).toEqual([true, false]);
    expect(await alerts()).toMatchObject({ count: 1 });
    expect(await prisma.adminAuditLog.count({ where: { action: 'SESSION_CHAT_REVIEW', targetId: id } })).toBe(1);
  });
});

describe('retention', () => {
  const OLD = { startsIn: -32 * DAY, status: 'Completed' };
  const write = (s, flags = []) => prisma.sessionChatMessage.create({ data: { sessionId: s.id, senderId: s.tutor.id, body: 'hola', flags } });

  it('deletes after 30 days, but keeps whole a chat with something pending', async () => {
    const [plain, alerted, reported, recent] = [
      await scenario(OLD), await scenario(OLD), await scenario(OLD), await scenario({ startsIn: -20 * DAY, status: 'Completed' }),
    ];
    for (const s of [plain, alerted, reported, recent]) await write(s);
    await write(alerted, ['phone']);
    await prisma.sessionChatMember.create({ data: { sessionId: plain.id, userId: plain.tutor.id } });
    await prisma.sessionNoShow.create({
      data: {
        sessionId: reported.id, sessionStart: reported.session.startTimestamp, tutorId: reported.tutor.id, absentParty: 'Student', reportedById: reported.tutor.id,
      },
    });

    expect(await pruneChats()).toEqual({ deleted: 1 });
    const count = (s) => prisma.sessionChatMessage.count({ where: { sessionId: s.id } });
    expect(await Promise.all([plain, alerted, reported, recent].map(count))).toEqual([0, 2, 1, 1]);
    expect(await prisma.sessionChatMember.count()).toBe(0);

    await prisma.sessionChatMessage.updateMany({ where: { sessionId: alerted.id }, data: { reviewedAt: new Date() } });
    expect(await pruneChats()).toEqual({ deleted: 2 });
  });
});
