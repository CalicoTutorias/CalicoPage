/**
 * The tutor confirms or declines every paid session, against a real Postgres.
 *
 *   - Whatever was booked (individual, group, 100 % coupon, prepaid package)
 *     waits for the tutor: no calendar event, no "confirmed" email.
 *   - Opening the link of the email changes nothing; answering does, once.
 *   - Declining keeps the session and offers who else can at that time; the
 *     student books it again with the same payment, or asks for the refund.
 *
 * Real route handlers, JWTs, services, repositories and Prisma. Replaced:
 * Google Calendar, Brevo, S3 and Vercel's waitUntil.
 */
import prisma from '@/lib/prisma';
import * as calendar from '@/lib/services/calico-calendar.service';
import * as emailService from '@/lib/services/email.service';
import { recordPaidSessionBooking } from '@/lib/services/session-checkout.service';
import { bookWithPackage } from '@/lib/services/package-booking.service';
import { signSessionResponseToken } from '@/lib/auth/session-response-token';
import { signToken } from '@/lib/auth/jwt';
import { GET as previewRoute, POST as answerRoute } from '@/app/api/session-responses/[token]/route';
import { PUT as acceptRoute } from '@/app/api/sessions/[id]/accept/route';
import { PUT as rejectRoute } from '@/app/api/sessions/[id]/reject/route';
import { PUT as cancelRoute } from '@/app/api/sessions/[id]/cancel/route';
import { GET as optionsRoute, POST as rebookRoute } from '@/app/api/sessions/[id]/rebook/route';
import {
  resetSessionData, createCoupon, createCourse, createTutorWithAvailability, createUser, offerCourse, slotAt, bearer,
} from './helpers/factory';

jest.mock('@vercel/functions', () => {
  const pending = [];
  return { ...jest.requireActual('@vercel/functions'), waitUntil: (p) => void pending.push(p), __pending: pending };
});
jest.mock('@/lib/services/calico-calendar.service');
jest.mock('@/lib/services/email.service');

process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
const MEET = 'https://meet.google.com/int-conf';
const PRICE = 40000;

const settle = async () => {
  const pending = jest.requireMock('@vercel/functions').__pending;
  while (pending.length) await Promise.allSettled(pending.splice(0));
};

async function call(handler, params, { user, body, method = 'GET' } = {}) {
  const res = await handler(new Request('http://localhost/api', {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { authorization: bearer(user) } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), { params: Promise.resolve(params) });
  const json = await res.json();
  await settle();
  return { status: res.status, body: json };
}

const api = {
  preview: (token) => call(previewRoute, { token }),
  answer: (token, body) => call(answerRoute, { token }, { method: 'POST', body }),
  accept: (user, id) => call(acceptRoute, { id }, { method: 'PUT', user }),
  reject: (user, id, reason) => call(rejectRoute, { id }, { method: 'PUT', user, body: { reason } }),
  cancel: (user, id, body) => call(cancelRoute, { id }, { method: 'PUT', user, body }),
  options: (user, id) => call(optionsRoute, { id }, { user }),
  rebook: (user, id, body) => call(rebookRoute, { id }, { method: 'POST', user, body }),
};

const emails = (kind) => emailService.sendTutorConfirmationEmail.mock.calls.filter(([, k]) => k === kind);
const tokenOf = (link) => decodeURIComponent(new URL(link).pathname.split('/').at(-1));
const read = (id) => prisma.session.findUnique({ where: { id }, include: { payments: true, participants: { orderBy: { joinedAt: 'asc' } }, invitations: true, attachments: true } });
const noticesOf = (userId, type) => prisma.notification.findMany({ where: { userId, type } });

let tutor; let student; let course; let tag = 0;

async function book({ groupSize = 1, amount = PRICE, slot = slotAt(), couponSnapshot = null, breakdown = {} } = {}) {
  tag += 1;
  const surcharge = (groupSize - 1) * 4000;
  const reference = `INT-CONF-${tag}`;
  await prisma.paymentIntent.create({ data: { reference, metadata: {}, kind: 'session' } });
  const { session } = await recordPaidSessionBooking({
    reference,
    wompiTransactionId: amount ? `int-conf-tx-${tag}` : null,
    studentId: student.id,
    tutorId: tutor.id,
    courseId: course.id,
    ...slot,
    topicsToReview: 'Derivadas',
    amountInPesos: amount + (amount ? surcharge : 0),
    breakdown: { originalAmount: PRICE + surcharge, discountAmount: 0, tutorPayoutBase: PRICE + surcharge, groupSurcharge: surcharge, ...breakdown },
    couponSnapshot,
    group: groupSize > 1 ? { groupSize, inviteEmails: ['invitada@int.local'] } : null,
  });
  await settle();
  return session;
}

/** Another tutor of the course; `price` null charges the recommended one. */
async function otherTutor({ price = null, name = 'Otra Tutora' } = {}) {
  const other = await createTutorWithAvailability();
  await prisma.user.update({ where: { id: other.id }, data: { name } });
  await prisma.tutorCourse.create({ data: { tutorId: other.id, courseId: course.id, status: 'Approved', pricePerHour: price } });
  return other;
}

beforeEach(async () => {
  await resetSessionData();
  jest.clearAllMocks();
  calendar.createTutoringSessionEvent.mockResolvedValue({ success: true, eventId: 'int-evt', meetLink: MEET });
  emailService.sendTutorConfirmationEmail.mockResolvedValue({ success: true });
  emailService.sendSessionConfirmedEmail.mockResolvedValue({ success: true });
  emailService.sendSessionInvitationEmail.mockResolvedValue({ success: true });
  emailService.sendSessionCancellationToAdmin.mockResolvedValue({ success: true });
  [tutor, student, course] = [await createTutorWithAvailability(), await createUser({ name: 'Laura' }), await createCourse({ basePrice: PRICE })];
  await offerCourse(tutor, course);
});

afterAll(() => prisma.$disconnect());

describe('booking: every kind waits for the tutor', () => {
  const expectWaiting = async (session) => {
    expect(await read(session.id)).toMatchObject({ status: 'Pending', tutorResponse: null, googleCalendarEventId: null });
    expect((await read(session.id)).confirmationRequestedAt).toBeInstanceOf(Date);
    expect(calendar.createTutoringSessionEvent).not.toHaveBeenCalled();
    expect(emailService.sendSessionConfirmedEmail).not.toHaveBeenCalled();
    expect(emails('request')).toHaveLength(1);
    const [recipient, , params] = emails('request')[0];
    expect(recipient.email).toBe(tutor.email);
    expect(params).toMatchObject({ studentName: 'Laura', courseName: expect.stringContaining('Int course'), modality: 'Virtual' });
    expect(params.confirmLink).toContain('/responder-tutoria/');
    expect(await noticesOf(tutor.id, 'pending_session_request')).toHaveLength(1);
  };

  it('individual', async () => expectWaiting(await book()));

  it('group, and its emails say so', async () => {
    await expectWaiting(await book({ groupSize: 3 }));
    expect(emails('request')[0][2].sessionType).toContain('Grupal');
  });

  it('100 % coupon', async () => {
    const coupon = await createCoupon({ discountValue: 100 });
    await expectWaiting(await book({ amount: 0, breakdown: { discountAmount: PRICE, couponId: coupon.id } }));
  });

  it('even when the tutor has the old auto-accept setting on', async () => {
    await prisma.schedule.update({ where: { userId: tutor.id }, data: { autoAcceptSession: true } });
    await expectWaiting(await book());
  });

  it('prepaid package: declining gives the hours back and nothing is refunded', async () => {
    const pkg = await prisma.sessionPackage.create({
      data: {
        studentId: student.id, tutorId: tutor.id, courseId: course.id, committedMinutes: 240, discountPercent: 10, pricePerHour: PRICE,
        amount: 144000, paidAt: new Date(), expiresAt: new Date(Date.now() + 60 * 86_400_000), status: 'ACTIVE', tutorSharePercent: 80,
      },
    });
    const { session } = await bookWithPackage({ packageId: pkg.id, studentId: student.id, ...slotAt() });
    await settle();
    await expectWaiting(session);

    expect((await api.reject(tutor, session.id)).status).toBe(200);
    expect((await read(session.id)).payments[0]).toMatchObject({ refundStatus: 'None', refundAmount: null });
    expect(emails('declined')[0][2].money).toContain('volvieron a tu paquete');
    const { body } = await api.options(student, session.id);
    expect(body).toMatchObject({ mode: 'package', slots: [], refund: { available: false } });
    expect((await api.rebook(student, session.id, { tutorId: tutor.id, ...slotAt({ daysFromToday: 5 }) })).status).toBe(409);
    // The four hours are there again.
    await expect(bookWithPackage({ packageId: pkg.id, studentId: student.id, ...slotAt({ daysFromToday: 6 }) }))
      .resolves.toMatchObject({ package: { remainingMinutes: 180 } });
  });
});

describe('answering from the email', () => {
  it('opening the link changes nothing; confirming schedules it and tells the student', async () => {
    const session = await book();
    const token = tokenOf(emails('request')[0][2].confirmLink);

    const seen = await api.preview(token);
    await api.preview(token);
    expect(seen.body.view).toMatchObject({ state: 'pending', studentName: 'Laura', topicsToReview: 'Derivadas' });
    expect((await read(session.id)).status).toBe('Pending');

    const done = await api.answer(token, { answer: 'confirm' });
    expect(done).toMatchObject({ status: 200, body: { changed: true, view: { state: 'confirmed' } } });
    expect(await read(session.id)).toMatchObject({
      status: 'Accepted', tutorResponse: 'Confirmed', tutorResponseChannel: 'Email', googleMeetLink: MEET, tutorRespondedAt: expect.any(Date),
    });
    expect(emails('confirmed')).toHaveLength(1);
    expect(emails('confirmed')[0]).toMatchObject([{ email: student.email }, 'confirmed', { meetLink: MEET }]);
    expect(await noticesOf(student.id, 'session_accepted')).toHaveLength(1);
  });

  it('two clicks at once: one answer, one event, one email, one notice', async () => {
    const session = await book();
    const token = tokenOf(emails('request')[0][2].confirmLink);
    const answers = await Promise.all([1, 2, 3].map(() => api.answer(token, { answer: 'confirm' })));

    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(answers.filter((a) => a.body.changed)).toHaveLength(1);
    expect(answers.every((a) => a.body.view.state === 'confirmed')).toBe(true);
    expect(calendar.createTutoringSessionEvent).toHaveBeenCalledTimes(1);
    expect(emails('confirmed')).toHaveLength(1);
    expect(await noticesOf(student.id, 'session_accepted')).toHaveLength(1);
    expect((await read(session.id)).status).toBe('Accepted');
  });

  it('confirm and decline at once: only one wins, and the students hear only that one', async () => {
    const session = await book();
    const token = tokenOf(emails('request')[0][2].confirmLink);
    await Promise.all([api.answer(token, { answer: 'confirm' }), api.reject(tutor, session.id)]);

    const { status } = await read(session.id);
    expect(['Accepted', 'Rejected']).toContain(status);
    expect(emails('confirmed')).toHaveLength(status === 'Accepted' ? 1 : 0);
    expect(emails('declined')).toHaveLength(status === 'Rejected' ? 1 : 0);
    expect(await prisma.notification.count({ where: { userId: student.id, type: { in: ['session_accepted', 'session_rejected'] } } })).toBe(1);
  });

  it('an answered session shows its state and does not change', async () => {
    const session = await book();
    const token = tokenOf(emails('request')[0][2].declineLink);
    await api.accept(tutor, session.id);
    expect((await api.answer(token, { answer: 'decline' })).body).toMatchObject({ changed: false, view: { state: 'confirmed' } });
    expect((await read(session.id)).status).toBe('Accepted');
  });

  it('refuses links that are not ours, expired, of a login or of another tutor', async () => {
    const session = await book();
    const start = session.startTimestamp;
    const expired = signSessionResponseToken({ sessionId: session.id, tutorId: tutor.id, expiresAt: new Date(Date.now() - 1000) });
    const stranger = signSessionResponseToken({ sessionId: session.id, tutorId: student.id, expiresAt: start });

    expect((await api.answer('nope', { answer: 'confirm' })).status).toBe(404);
    expect((await api.answer(signToken(tutor), { answer: 'confirm' })).status).toBe(404);
    expect((await api.answer(expired, { answer: 'confirm' })).body.view.state).toBe('expired');
    const other = await api.answer(stranger, { answer: 'confirm' });
    expect(other.body.view).toEqual({ state: 'reassigned' }); // nothing about the session
    expect((await api.answer(tokenOf(emails('request')[0][2].confirmLink), { answer: 'maybe' })).status).toBe(400);
    expect((await read(session.id)).status).toBe('Pending');
    // The link of the email is not a login.
    expect((await call(acceptRoute, { id: session.id }, { method: 'PUT', user: student })).status).toBe(403);
  });
});

describe('answering from the app', () => {
  it('only its tutor, and pressing twice is harmless', async () => {
    const session = await book();
    const stranger = await createTutorWithAvailability();
    expect((await api.accept(stranger, session.id)).status).toBe(403);
    expect((await api.accept(tutor, session.id)).body).toMatchObject({ success: true, changed: true });
    expect((await api.accept(tutor, session.id)).body).toMatchObject({ success: true, changed: false });
    expect((await api.reject(tutor, session.id)).body).toMatchObject({ code: 'ALREADY_ANSWERED', sessionStatus: 'Accepted' });
    expect((await read(session.id)).tutorResponseChannel).toBe('App');
  });

  it('does not confirm a session whose time already came, but it can be declined', async () => {
    const session = await book();
    const past = new Date(Date.now() - 60_000);
    await prisma.session.update({ where: { id: session.id }, data: { startTimestamp: past, endTimestamp: new Date(past.getTime() + 3_600_000) } });
    expect((await api.accept(tutor, session.id)).body.code).toBe('SESSION_STARTED');
    expect((await api.reject(tutor, session.id)).status).toBe(200);
  });
});

describe('declining', () => {
  it('keeps the session, leaves the money due and offers who else can', async () => {
    const same = await otherTutor({ name: 'Mismo Precio' });
    await otherTutor({ price: 48000, name: 'Más Caro' });
    const busy = await otherTutor({ name: 'Ocupada' });
    const session = await book();
    await prisma.session.create({
      data: {
        courseId: course.id, tutorId: busy.id, sessionType: 'Individual', locationType: 'Virtual', status: 'Accepted',
        startTimestamp: session.startTimestamp, endTimestamp: session.endTimestamp,
      },
    });

    await api.reject(tutor, session.id, '  Tengo parcial  ');

    const row = await read(session.id);
    expect(row).toMatchObject({ status: 'Rejected', tutorResponse: 'Declined', tutorResponseReason: 'Tengo parcial' });
    expect(row.payments[0].refundStatus).toBe('Pending');
    expect(Number(row.payments[0].refundAmount)).toBe(PRICE);
    const [recipient, , params] = emails('declined')[0];
    expect(recipient.email).toBe(student.email);
    expect(params).toMatchObject({ reason: 'Tengo parcial', canAct: true, actionLink: `http://localhost:3000/sessions/${session.id}/reagendar` });
    expect(params.alternatives.map((a) => a.name)).toEqual(['Mismo Precio', 'Más Caro']);
    expect(params.alternatives[0].detail).toContain('no pagas de nuevo');
    expect(params.alternatives[1].detail).toContain('48.000');
    expect((await noticesOf(student.id, 'session_rejected'))[0].metadata).toMatchObject({ canRebook: true });
    expect(calendar.createTutoringSessionEvent).not.toHaveBeenCalled();

    const { body } = await api.options(student, session.id);
    expect(body.tutors.map((x) => x.id).sort()).toEqual([tutor.id, same.id, busy.id].sort());
    const thatHour = body.slots.find((s) => s.startTimestamp === session.startTimestamp.toISOString());
    expect(thatHour.options.map((o) => o.tutorId)).toEqual([same.id]);
  });

  it('without anyone else at that time the email offers none', async () => {
    const session = await book();
    await api.reject(tutor, session.id);
    expect(emails('declined')[0][2].alternatives).toEqual([]);
  });

  it('a group: everybody hears it, only who booked can act', async () => {
    const session = await book({ groupSize: 3 });
    const guest = await createUser({ name: 'Invitado' });
    await prisma.sessionParticipant.create({ data: { sessionId: session.id, studentId: guest.id, joinedAt: new Date(Date.now() + 1000) } });
    await api.reject(tutor, session.id);

    expect(emails('declined').map(([to, , p]) => [to.email, p.canAct]).sort()).toEqual([[student.email, true], [guest.email, false]].sort());
    expect((await noticesOf(guest.id, 'session_rejected'))[0].metadata).toMatchObject({ canRebook: false });
    expect((await api.options(guest, session.id)).status).toBe(403);
    expect((await api.options(await createUser(), session.id)).status).toBe(404);
  });
});

describe('booking it again', () => {
  it('moves the payment, the group and the files to a new session that waits for its tutor', async () => {
    const other = await otherTutor();
    await prisma.schedule.update({ where: { userId: other.id }, data: { maxGroupSize: 4 } });
    await prisma.schedule.update({ where: { userId: tutor.id }, data: { maxGroupSize: 4 } });
    const session = await book({ groupSize: 3 });
    const guest = await createUser({ name: 'Invitado' });
    await prisma.sessionParticipant.create({ data: { sessionId: session.id, studentId: guest.id, joinedAt: new Date(Date.now() + 1000) } });
    await prisma.sessionAttachment.create({ data: { sessionId: session.id, s3Key: 'k', fileName: 'taller.pdf', fileSize: 1, mimeType: 'application/pdf' } });
    const [payment] = (await read(session.id)).payments;
    await api.reject(tutor, session.id);

    const { status, body } = await api.rebook(student, session.id, { tutorId: other.id, startTimestamp: session.startTimestamp });
    expect(status).toBe(201);

    const fresh = await read(body.session.id);
    expect(fresh).toMatchObject({
      status: 'Pending', tutorId: other.id, rebookedFromId: session.id, sessionType: 'Group', maxCapacity: 3, topicsToReview: 'Derivadas',
    });
    expect(fresh.payments).toHaveLength(1);
    expect(fresh.payments[0]).toMatchObject({ id: payment.id, tutorId: other.id, refundStatus: 'None', refundAmount: null });
    expect(fresh.participants.map((p) => p.studentId)).toEqual([student.id, guest.id]);
    expect(fresh.attachments).toHaveLength(1);
    expect(fresh.invitations).toHaveLength(1);
    const old = await read(session.id);
    expect(old).toMatchObject({ status: 'Rejected' });
    expect(old.payments).toHaveLength(0);
    expect(emails('request').at(-1)[0].email).toBe(other.email);
    expect(await noticesOf(guest.id, 'session_rebooked')).toHaveLength(1);

    // And the new tutor can confirm it.
    expect((await api.answer(tokenOf(emails('request').at(-1)[2].confirmLink), { answer: 'confirm' })).body.view.state).toBe('confirmed');
  });

  it('twice at once books it once, and it cannot be refunded after', async () => {
    const session = await book();
    await api.reject(tutor, session.id);
    const results = await Promise.all([5, 6].map((d) => (
      api.rebook(student, session.id, { tutorId: tutor.id, startTimestamp: slotAt({ daysFromToday: d }).startTimestamp })
    )));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.payment.count()).toBe(1);
    expect(await prisma.session.count({ where: { rebookedFromId: session.id } })).toBe(1);
    expect((await api.cancel(student, session.id, { refundMethod: 'nequi' })).status).toBe(400);
  });

  it('refuses the same hour of the same tutor, a dearer tutor and an hour nobody offers', async () => {
    const dear = await otherTutor({ price: 48000 });
    const session = await book();
    await api.reject(tutor, session.id);
    const at = (tutorId, startTimestamp) => api.rebook(student, session.id, { tutorId, startTimestamp });

    expect((await at(tutor.id, session.startTimestamp)).body.code).toBe('TUTOR_NOT_ELIGIBLE');
    expect((await at(dear.id, session.startTimestamp)).body.code).toBe('TUTOR_NOT_ELIGIBLE');
    expect((await at(tutor.id, slotAt({ time: '22:00' }).startTimestamp)).body.code).toBe('OUTSIDE_AVAILABILITY');
    expect((await at(tutor.id, 'x')).status).toBe(400);
    expect(await prisma.session.count()).toBe(1);
  });

  it('asking for the refund instead closes it: no more rebooking', async () => {
    const session = await book();
    await api.reject(tutor, session.id);
    expect((await api.options(student, session.id)).body.refund).toEqual({ available: true, amount: PRICE });
    expect((await api.cancel(student, session.id, { refundMethod: 'nequi' })).body.refund).toMatchObject({ amount: PRICE, method: 'nequi' });
    const again = await api.rebook(student, session.id, { tutorId: tutor.id, ...slotAt({ daysFromToday: 5 }) });
    expect(again.body.code).toBe('REBOOK_NOT_AVAILABLE');
    expect((await read(session.id)).payments[0].refundStatus).toBe('Pending');
  });
});
