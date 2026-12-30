/**
 * A tutor who does not answer a paid session, against a real Postgres.
 *
 *   - The request tells the time to answer; past it the answer is refused.
 *   - The sweep closes the session, keeps it and tells the student once: up to
 *     3 tutors at the same time until the first of them closes, or that nobody can.
 *   - The 20-minute reminder goes only with exactly one tutor left and only if
 *     the student has not booked again.
 *   - Nothing is sent to a student between 10 p. m. and 10 a. m.
 *
 * Real services, repositories and Prisma. Replaced: Google Calendar, Brevo and
 * Vercel's waitUntil. `min_booking_notice` rules here when it is not the default,
 * to have tutors with different notice.
 */
import prisma from '@/lib/prisma';
import * as calendar from '@/lib/services/calico-calendar.service';
import * as emailService from '@/lib/services/email.service';
import { recordPaidSessionBooking } from '@/lib/services/session-checkout.service';
import { bookWithPackage } from '@/lib/services/package-booking.service';
import { sweepTutorTimeouts } from '@/lib/services/tutor-timeout.service';
import { answer, answerByToken, previewByToken } from '@/lib/services/tutor-confirmation.service';
import { getOptions, rebook } from '@/lib/services/session-rebook.service';
import { POST as jobRoute } from '@/app/api/jobs/tutor-timeouts/route';
import {
  resetSessionData, createCoupon, createCourse, createTutorWithAvailability, createUser, offerCourse, slotAt,
} from './helpers/factory';

jest.mock('@vercel/functions', () => {
  const pending = [];
  return { ...jest.requireActual('@vercel/functions'), waitUntil: (p) => void pending.push(p), __pending: pending };
});
jest.mock('@/lib/services/calico-calendar.service');
jest.mock('@/lib/services/email.service');
jest.mock('@/shared/config/availability', () => {
  const actual = jest.requireActual('@/shared/config/availability');
  const DEFAULT_HOURS = 24;
  return {
    ...actual,
    bookingNoticeMinutesOf: (schedule) => (
      [undefined, DEFAULT_HOURS].includes(schedule?.minBookingNotice) ? actual.STUDENT_BOOKING_NOTICE_MINUTES : schedule.minBookingNotice * 60
    ),
  };
});

process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
const PRICE = 40000;
const MINUTE = 60_000;

const settle = async () => {
  const pending = jest.requireMock('@vercel/functions').__pending;
  while (pending.length) await Promise.allSettled(pending.splice(0));
};
const emails = (kind) => emailService.sendTutorConfirmationEmail.mock.calls.filter(([, k]) => k === kind);
const read = (id) => prisma.session.findUnique({ where: { id }, include: { payments: true, rebookedTo: true } });
const notices = (userId) => prisma.notification.findMany({ where: { userId, type: 'session_tutor_timeout' } });
const tokenOf = (link) => decodeURIComponent(new URL(link).pathname.split('/').at(-1));
/** `time` on the day of the session (or `days` before it), Bogotá. */
const at = (time, days = 0) => new Date(slotAt({ daysFromToday: 3 - days, time }).startTimestamp);

let tutor; let student; let course; let tag = 0;

/** 5 p. m. in three days: with 6 h of notice, 11 a. m. is the limit to take it. */
async function book({ groupSize = 1, amount = PRICE, slot = slotAt({ time: '17:00' }), couponSnapshot = null, breakdown = {} } = {}) {
  tag += 1;
  const surcharge = (groupSize - 1) * 4000;
  const reference = `INT-TIMEOUT-${tag}`;
  await prisma.paymentIntent.create({ data: { reference, metadata: {}, kind: 'session' } });
  const { session } = await recordPaidSessionBooking({
    reference,
    wompiTransactionId: amount ? `int-timeout-tx-${tag}` : null,
    studentId: student.id,
    tutorId: tutor.id,
    courseId: course.id,
    ...slot,
    amountInPesos: amount + (amount ? surcharge : 0),
    breakdown: { originalAmount: PRICE + surcharge, discountAmount: 0, tutorPayoutBase: PRICE + surcharge, groupSurcharge: surcharge, ...breakdown },
    couponSnapshot,
    group: groupSize > 1 ? { groupSize, inviteEmails: [] } : null,
  });
  await settle();
  return session;
}

async function otherTutor(name, { notice, price = null } = {}) {
  const other = await createTutorWithAvailability();
  await prisma.user.update({ where: { id: other.id }, data: { name } });
  if (notice) await prisma.schedule.update({ where: { userId: other.id }, data: { minBookingNotice: notice } });
  await prisma.tutorCourse.create({ data: { tutorId: other.id, courseId: course.id, status: 'Approved', pricePerHour: price } });
  return other;
}

const sweep = (now) => sweepTutorTimeouts({ now });

beforeEach(async () => {
  await resetSessionData();
  jest.clearAllMocks();
  calendar.createTutoringSessionEvent.mockResolvedValue({ success: true, eventId: 'int-evt', meetLink: 'https://meet.google.com/x' });
  emailService.sendTutorConfirmationEmail.mockResolvedValue({ success: true });
  emailService.sendSessionConfirmedEmail.mockResolvedValue({ success: true });
  [tutor, student, course] = [await createTutorWithAvailability(), await createUser({ name: 'Laura' }), await createCourse({ basePrice: PRICE })];
  await offerCourse(tutor, course);
});

afterAll(() => prisma.$disconnect());

describe('the time to answer', () => {
  it('is written with the request and told in its email', async () => {
    const session = await book();
    const row = await read(session.id);
    expect(row.tutorResponseDeadline - row.confirmationRequestedAt).toBe(120 * MINUTE);
    expect(emails('request')[0][2]).toMatchObject({ timeToAnswer: '2 horas', respondBy: expect.stringMatching(/\d:\d\d/) });
    expect(await sweep(new Date())).toMatchObject({ expired: 0 });
    expect((await read(session.id)).status).toBe('Pending');
  });

  it('a late answer is refused, before and after the sweep, from the app and the email', async () => {
    const session = await book();
    const token = tokenOf(emails('request')[0][2].confirmLink);
    const late = at('12:00', 1);
    const reply = (given) => answer({ sessionId: session.id, tutorId: tutor.id, answer: given, channel: 'App', now: late });

    await expect(reply('confirm')).rejects.toMatchObject({ code: 'RESPONSE_EXPIRED' });
    await expect(reply('decline')).rejects.toMatchObject({ code: 'RESPONSE_EXPIRED' });
    expect((await read(session.id)).status).toBe('Pending');

    await sweep(late);
    await expect(reply('decline')).rejects.toMatchObject({ code: 'RESPONSE_EXPIRED' });
    expect((await previewByToken(token, late)).state).toBe('expired');
    expect(await answerByToken(token, { answer: 'confirm' }, late)).toMatchObject({ changed: false, view: { state: 'expired' } });
    expect(await read(session.id)).toMatchObject({ status: 'Rejected', tutorResponse: 'NoResponse', tutorRespondedAt: null });
    expect(calendar.createTutoringSessionEvent).not.toHaveBeenCalled();
  });

  it('answered in time: the sweep leaves it alone', async () => {
    const session = await book();
    await answer({ sessionId: session.id, tutorId: tutor.id, answer: 'confirm', channel: 'App' });
    await settle();
    expect(await sweep(at('12:00', 1))).toMatchObject({ expired: 0, notified: 0 });
    expect((await read(session.id)).status).toBe('Accepted');
  });

  it('a session that already waited before this had no limit: it does not expire', async () => {
    const session = await book();
    await prisma.session.update({ where: { id: session.id }, data: { tutorResponseDeadline: null } });
    expect(await sweep(at('12:00', 1))).toMatchObject({ expired: 0 });
  });
});

describe('with one tutor left', () => {
  it('offers it until it closes, reminds once at 20 minutes and never again', async () => {
    const ana = await otherTutor('Ana');
    const session = await book();
    expect(await sweep(at('12:00', 1))).toMatchObject({ expired: 1, notified: 1, reminded: 0, failed: 0 });

    const row = await read(session.id);
    expect(row).toMatchObject({ status: 'Rejected', tutorId: tutor.id, timeoutOutcome: 'Alternatives', rebookDeadlineAt: at('11:00') });
    expect(row.payments[0].refundStatus).toBe('Pending');
    const [to, , params] = emails('timeoutOptions')[0];
    expect(to.email).toBe(student.email);
    expect(params.alternatives).toEqual([{ name: 'Ana', detail: 'Mismo precio: no pagas de nuevo' }]);
    expect(params.limit).toMatch(/11:00/);
    expect(params.actionLink).toBe(`http://localhost:3000/sessions/${session.id}/reagendar`);
    expect((await notices(student.id))[0].metadata).toMatchObject({ canRebook: true, alternatives: 1, until: at('11:00').toISOString() });

    expect(await sweep(at('10:35'))).toMatchObject({ notified: 0, reminded: 0 });
    const runs = await Promise.all([sweep(at('10:42')), sweep(at('10:42'))]);
    expect(runs[0].reminded + runs[1].reminded).toBe(1);
    expect(await sweep(at('10:47'))).toMatchObject({ reminded: 0 });
    expect(emails('timeoutReminder')).toHaveLength(1);
    expect(emails('timeoutReminder')[0][2]).toMatchObject({ minutesLeft: 18, alternatives: [{ name: 'Ana' }] });
    expect((await read(session.id)).reminder20mSentAt).toEqual(at('10:42'));

    // Still open: the page offers it until 11; after that the server refuses it.
    const options = (now) => getOptions({ sessionId: session.id, userId: student.id, now });
    expect(await options(at('10:50'))).toMatchObject({ sameTime: [{ id: ana.id }], sameTimeUntil: at('11:00'), session: { noResponse: true } });
    expect(await options(at('11:01'))).toMatchObject({ sameTime: [], sameTimeUntil: null });
    await expect(rebook({ sessionId: session.id, userId: student.id, tutorId: ana.id, startTimestamp: session.startTimestamp, now: at('11:01') }))
      .rejects.toMatchObject({ code: 'NOTICE_TOO_SHORT' });
  });

  it('no reminder when the student already booked again', async () => {
    const ana = await otherTutor('Ana');
    const session = await book();
    await sweep(at('12:00', 1));
    const { session: fresh } = await rebook({ sessionId: session.id, userId: student.id, tutorId: ana.id, startTimestamp: session.startTimestamp });
    await prisma.session.update({ where: { id: fresh.id }, data: { tutorResponseDeadline: null } });
    expect(await sweep(at('10:45'))).toMatchObject({ reminded: 0 });
    expect(emails('timeoutReminder')).toHaveLength(0);
  });

  it('no reminder when they asked for the refund, or when that tutor got busy', async () => {
    const ana = await otherTutor('Ana');
    const session = await book();
    await sweep(at('12:00', 1));
    await prisma.session.update({ where: { id: session.id }, data: { refundMethod: 'nequi' } });
    expect(await sweep(at('10:45'))).toMatchObject({ reminded: 0 });

    await prisma.session.update({ where: { id: session.id }, data: { refundMethod: null } });
    await prisma.session.create({
      data: {
        courseId: course.id, tutorId: ana.id, sessionType: 'Individual', locationType: 'Virtual', status: 'Accepted',
        startTimestamp: session.startTimestamp, endTimestamp: session.endTimestamp,
      },
    });
    expect(await sweep(at('10:45'))).toMatchObject({ reminded: 0 });
    expect(emails('timeoutReminder')).toHaveLength(0);
  });

  it('late for the reminder: it is not sent', async () => {
    await otherTutor('Ana');
    await book();
    await sweep(at('12:00', 1));
    expect(await sweep(at('10:55'))).toMatchObject({ reminded: 0 });
  });
});

describe('with several tutors', () => {
  it('offers three, the same ones each time, until the first of them closes, and does not remind', async () => {
    await otherTutor('Ana');
    await otherTutor('Beto', { notice: 5 }); // closes at noon
    await otherTutor('Caro', { price: 48000 });
    await otherTutor('Dani');
    const session = await book();
    await sweep(at('12:00', 1));

    const [, , params] = emails('timeoutOptions')[0];
    expect(params.alternatives.map((a) => a.name)).toEqual(['Ana', 'Beto', 'Dani']); // same price first, then by name
    expect((await read(session.id)).rebookDeadlineAt).toEqual(at('11:00')); // Ana and Dani, not Beto
    expect(await sweep(at('10:45'))).toMatchObject({ reminded: 0 });
    const { sameTime } = await getOptions({ sessionId: session.id, userId: student.id, now: at('10:45') });
    expect(sameTime.map((a) => a.name)).toEqual(['Ana', 'Beto', 'Dani']);
  });

  it('once the strict ones close and one is left, it is that one that is reminded', async () => {
    await otherTutor('Ana');
    await otherTutor('Beto', { notice: 5 });
    await book();
    await sweep(at('12:00', 1));
    expect(await sweep(at('10:45'))).toMatchObject({ reminded: 0 }); // two are left
    expect(await sweep(at('11:43'))).toMatchObject({ reminded: 1 });
    expect(emails('timeoutReminder')[0][2]).toMatchObject({ alternatives: [{ name: 'Beto' }], minutesLeft: 17 });
  });

  it('leaves out who cannot be booked with their notice', async () => {
    await otherTutor('Lejos', { notice: 72 });
    await otherTutor('Ana');
    await book();
    await sweep(at('12:00', 1));
    expect(emails('timeoutOptions')[0][2].alternatives.map((a) => a.name)).toEqual(['Ana']);
  });
});

describe('with nobody else', () => {
  it('says it, with another time and Calico on WhatsApp', async () => {
    const session = await book();
    expect(await sweep(at('12:00', 1))).toMatchObject({ expired: 1, notified: 1 });
    expect(await read(session.id)).toMatchObject({ timeoutOutcome: 'NoAlternatives', rebookDeadlineAt: null });
    expect(emails('timeoutNone')[0][2]).toMatchObject({ canAct: true, whatsappLink: expect.stringContaining('https://wa.me/57') });
    expect((await notices(student.id))[0]).toMatchObject({ message: expect.stringContaining('escríbele a Calico'), metadata: { alternatives: 0, until: null } });
    expect(await sweep(at('13:00', 1))).toMatchObject({ expired: 0, notified: 0 });
    expect(emails('timeoutNone')).toHaveLength(1);
  });
});

describe('at night', () => {
  it('closes it but waits until 10 a. m. to tell the student', async () => {
    await otherTutor('Ana');
    const session = await book();
    expect(await sweep(at('03:00', 1))).toMatchObject({ expired: 1, notified: 0, studentHours: false });
    expect(await notices(student.id)).toHaveLength(0);
    expect(await sweep(at('09:59', 1))).toMatchObject({ notified: 0 });
    expect(await sweep(at('10:00', 1))).toMatchObject({ notified: 1 });
    expect(emails('timeoutOptions')).toHaveLength(1);
    expect((await read(session.id)).timeoutNotifiedAt).toEqual(at('10:00', 1));
  });

  it('looks again at 10 a. m.: solved meanwhile, says nothing', async () => {
    const ana = await otherTutor('Ana');
    const session = await book();
    await sweep(at('03:00', 1));
    const { session: fresh } = await rebook({ sessionId: session.id, userId: student.id, tutorId: ana.id, startTimestamp: session.startTimestamp });
    await prisma.session.update({ where: { id: fresh.id }, data: { tutorResponseDeadline: null } });
    expect(await sweep(at('10:00', 1))).toMatchObject({ notified: 0 });
  });

  it('looks again at 10 a. m.: with under 20 minutes left it does not offer that tutor', async () => {
    await otherTutor('Ana', { notice: 7 }); // 17:00 − 7 h = 10:00
    await book();
    await sweep(at('03:00'));
    expect(await sweep(at('10:00'))).toMatchObject({ notified: 1, reminded: 0 });
    expect(emails('timeoutOptions')).toHaveLength(0);
    expect(emails('timeoutNone')).toHaveLength(1);
  });

  it('a limit at 3 a. m. is told, and reminded, as 10 p. m.', async () => {
    await otherTutor('Ana');
    const session = await book({ slot: slotAt({ time: '09:00' }) }); // closes at 3 a. m.
    await sweep(at('12:00', 1));
    expect(emails('timeoutOptions')[0][2].limit).toMatch(/10:00\s*p/);
    expect((await read(session.id)).rebookDeadlineAt).toEqual(at('22:00', 1));
    expect(await sweep(at('21:45', 1))).toMatchObject({ reminded: 1 });
    // Awake after ten: it is still possible, without a limit that makes no sense.
    expect(await getOptions({ sessionId: session.id, userId: student.id, now: at('23:00', 1) }))
      .toMatchObject({ sameTime: [{ name: 'Ana' }], sameTimeUntil: null });
  });
});

describe('every kind of session', () => {
  it('group: whoever booked chooses, the guest only hears it', async () => {
    const ana = await otherTutor('Ana');
    const session = await book({ groupSize: 3 });
    const guest = await createUser({ name: 'Invitado' });
    await prisma.sessionParticipant.create({ data: { sessionId: session.id, studentId: guest.id, joinedAt: new Date(Date.now() + 1000) } });
    await sweep(at('12:00', 1));
    expect(emails('timeoutOptions').map(([to]) => to.email)).toEqual([student.email]);
    expect(emails('timeoutNone')).toMatchObject([[{ email: guest.email }, 'timeoutNone', { canAct: false }]]);
    expect((await notices(guest.id))[0].metadata.canRebook).toBe(false);
    const { session: fresh } = await rebook({ sessionId: session.id, userId: student.id, tutorId: ana.id, startTimestamp: session.startTimestamp });
    expect(await read(fresh.id)).toMatchObject({ sessionType: 'Group', status: 'Pending', tutorResponseDeadline: expect.any(Date) });
  });

  it('100 % coupon', async () => {
    await otherTutor('Ana');
    const coupon = await createCoupon({ discountValue: 100 });
    const session = await book({ amount: 0, breakdown: { discountAmount: PRICE, couponId: coupon.id } });
    expect(await sweep(at('12:00', 1))).toMatchObject({ expired: 1, notified: 1, failed: 0 });
    expect((await read(session.id)).payments[0].refundStatus).toBe('None');
    expect(emails('timeoutOptions')).toHaveLength(1);
  });

  it('prepaid package: the hours go back', async () => {
    const pkg = await prisma.sessionPackage.create({
      data: {
        studentId: student.id, tutorId: tutor.id, courseId: course.id, committedMinutes: 240, discountPercent: 10, pricePerHour: PRICE,
        amount: 144000, paidAt: new Date(), expiresAt: new Date(Date.now() + 60 * 86_400_000), status: 'ACTIVE', tutorSharePercent: 80,
      },
    });
    await bookWithPackage({ packageId: pkg.id, studentId: student.id, ...slotAt({ time: '17:00' }) });
    await settle();
    expect(await sweep(at('12:00', 1))).toMatchObject({ expired: 1, notified: 1, failed: 0 });
    expect(emails('timeoutNone')[0][2].money).toContain('volvieron a tu paquete');
    await expect(bookWithPackage({ packageId: pkg.id, studentId: student.id, ...slotAt({ daysFromToday: 6 }) }))
      .resolves.toMatchObject({ package: { remainingMinutes: 180 } });
  });
});

describe('booking it again', () => {
  it('the same tutor at another time, never at the one they let pass', async () => {
    const session = await book();
    await sweep(at('12:00', 1));
    const again = (startTimestamp) => rebook({ sessionId: session.id, userId: student.id, tutorId: tutor.id, startTimestamp });
    await expect(again(session.startTimestamp)).rejects.toMatchObject({ code: 'TUTOR_NOT_ELIGIBLE' });
    const { session: fresh } = await again(slotAt({ daysFromToday: 5 }).startTimestamp);
    expect(fresh).toMatchObject({ status: 'Pending', tutorId: tutor.id });
    expect((await read(session.id)).payments).toHaveLength(0);
  });

  it('a second tutor does not answer either: the first one is not offered for that time again', async () => {
    const ana = await otherTutor('Ana');
    const beto = await otherTutor('Beto');
    const session = await book();
    await sweep(at('12:00', 1));
    const { session: second } = await rebook({ sessionId: session.id, userId: student.id, tutorId: ana.id, startTimestamp: session.startTimestamp });
    await sweep(at('15:00', 1));
    expect(emails('timeoutOptions').at(-1)[2].alternatives.map((a) => a.name)).toEqual(['Beto']);
    const options = await getOptions({ sessionId: second.id, userId: student.id, now: at('15:00', 1) });
    const thatHour = options.slots.find((s) => s.startTimestamp === new Date(session.startTimestamp).toISOString());
    expect(thatHour.options.map((o) => o.tutorId)).toEqual([beto.id]);
    await expect(rebook({ sessionId: second.id, userId: student.id, tutorId: tutor.id, startTimestamp: session.startTimestamp }))
      .rejects.toMatchObject({ code: 'TUTOR_NOT_ELIGIBLE' });
  });
});

describe('robustness', () => {
  it('two sweeps at once close and tell once', async () => {
    await otherTutor('Ana');
    await book();
    const runs = await Promise.all([1, 2, 3].map(() => sweep(at('12:00', 1))));
    expect(runs.reduce((sum, r) => sum + r.expired, 0)).toBe(1);
    expect(runs.reduce((sum, r) => sum + r.notified, 0)).toBe(1);
    expect(emails('timeoutOptions')).toHaveLength(1);
    expect(await notices(student.id)).toHaveLength(1);
  });

  it('Brevo down: the student still has the in-app notice and nothing is repeated', async () => {
    const session = await book();
    emailService.sendTutorConfirmationEmail.mockRejectedValue(new Error('brevo down'));
    expect(await sweep(at('12:00', 1))).toMatchObject({ notified: 1 });
    expect(await notices(student.id)).toHaveLength(1);
    expect((await read(session.id)).timeoutNotifiedAt).not.toBeNull();
  });

  it('the job needs the secret', async () => {
    process.env.ADMIN_SECRET = 'int-secret';
    const run = (headers) => jobRoute(new Request('http://localhost/api/jobs/tutor-timeouts', { method: 'POST', headers }));
    expect((await run({})).status).toBe(401);
    const res = await run({ 'x-admin-secret': 'int-secret' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, expired: 0 });
  });
});
