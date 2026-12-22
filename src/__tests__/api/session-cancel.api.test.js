/**
 * @jest-environment node
 *
 * PUT /api/sessions/:id/cancel — the route and its service, with the
 * repositories, the calendar and the emails mocked. What is written to the
 * database is covered by src/__integration__/session-cancellation.int.test.js.
 */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('@/lib/repositories/session.repository', () => ({
  __esModule: true, findById: jest.fn(), cancelByUser: jest.fn(), setRefundMethod: jest.fn(), findPaidPayments: jest.fn(),
}));
jest.mock('@/lib/auth/middleware', () => ({ authenticateRequest: jest.fn() }));
jest.mock('@/lib/services/calico-calendar.service', () => ({ cancelTutoringSessionEvent: jest.fn() }));
jest.mock('@/lib/services/notification.service', () => ({ notifySessionCancelled: jest.fn() }));
jest.mock('@/lib/services/email.service', () => ({
  sendSessionCancellationToStudent: jest.fn().mockResolvedValue(),
  sendSessionCancellationToTutor: jest.fn().mockResolvedValue(),
  sendSessionCancellationToAdmin: jest.fn().mockResolvedValue(),
}));

const repo = require('@/lib/repositories/session.repository');
const { authenticateRequest } = require('@/lib/auth/middleware');
const calendar = require('@/lib/services/calico-calendar.service');
const notifications = require('@/lib/services/notification.service');
const email = require('@/lib/services/email.service');
const { PUT } = require('@/app/api/sessions/[id]/cancel/route');
const { makeSession } = require('../fixtures/booking.fixtures');

const STUDENT = 42;
const TUTOR = 99;
const inHours = (h) => new Date(Date.now() + h * 3_600_000);
const paid = (over = {}) => ({ id: 'pay_1', status: 'paid', amount: '45000', refundStatus: 'None', ...over });
const ANSWER = { reason: 'Se me cruzó un parcial', refundMethod: 'nequi', refundMethodDetails: '3100000000' };

function given(over = {}) {
  repo.findById.mockResolvedValue(makeSession({
    startTimestamp: inHours(24), payments: [paid()], noShows: [], googleCalendarEventId: 'evt', ...over,
  }));
}

async function cancelAs(sub, body) {
  authenticateRequest.mockReturnValue({ sub });
  const res = await PUT(
    new Request('http://x/api/sessions/sess_1/cancel', { method: 'PUT', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: 'sess_1' }) },
  );
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  repo.cancelByUser.mockResolvedValue(true);
  repo.setRefundMethod.mockResolvedValue(true);
  repo.findPaidPayments.mockResolvedValue([{ id: 'pay_1', amount: '45000', refundAmount: '42750', tutorPayoutAmount: '36000' }]);
});
afterEach(() => jest.restoreAllMocks());

describe('the student who booked', () => {
  it('cancels in time and gets 95 % back', async () => {
    given();
    const { status, body } = await cancelAs(STUDENT, { ...ANSWER, expectedRefund: 42750 });

    expect(status).toBe(200);
    expect(body.refund).toEqual({ original: 45000, amount: 42750, percent: 95, method: 'nequi', fromPackage: false, hoursReturned: false });
    expect(repo.cancelByUser).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'sess_1', userId: STUDENT, rule: 'Early', refundMethod: 'nequi', refundMethodDetails: '3100000000',
    }));
    expect(calendar.cancelTutoringSessionEvent).toHaveBeenCalledWith('evt');
    expect(notifications.notifySessionCancelled).toHaveBeenCalledWith(expect.anything(), STUDENT, { tutorShare: 0, hoursReturned: false });
    expect(email.sendSessionCancellationToStudent.mock.calls[0][6]).toBe(42750);
    expect(email.sendSessionCancellationToAdmin.mock.calls[0].slice(3)).toEqual([45000, 'nequi', '3100000000', 42750]);
  });

  it('cancels at the last hour: 45 % back and the tutor hears their part', async () => {
    given({ startTimestamp: inHours(0.5) });
    repo.findPaidPayments.mockResolvedValue([{ id: 'pay_1', amount: '45000', refundAmount: '20250', tutorPayoutAmount: '18000' }]);

    const { body } = await cancelAs(STUDENT, { ...ANSWER, expectedRefund: 20250 });

    expect(body.refund).toMatchObject({ amount: 20250, percent: 45 });
    expect(repo.cancelByUser).toHaveBeenCalledWith(expect.objectContaining({ rule: 'Late' }));
    expect(notifications.notifySessionCancelled).toHaveBeenCalledWith(expect.anything(), STUDENT, { tutorShare: 18000, hoursReturned: false });
  });

  it('is asked again when the refund went down while the window was open', async () => {
    given({ startTimestamp: inHours(0.9) });
    const { status, body } = await cancelAs(STUDENT, { ...ANSWER, expectedRefund: 42750 });
    expect(status).toBe(409);
    expect(body).toMatchObject({ code: 'REFUND_CHANGED', refund: 20250 });
    expect(repo.cancelByUser).not.toHaveBeenCalled();
  });

  it('needs no refund method when nothing was paid', async () => {
    given({ payments: [paid({ status: 'pending' })] });
    repo.findPaidPayments.mockResolvedValue([]);
    const { status, body } = await cancelAs(STUDENT, { reason: 'Ya no la necesito' });
    expect(status).toBe(200);
    expect(body.refund).toMatchObject({ amount: 0, method: null });
  });

  it.each([
    ['without a reason', { refundMethod: 'nequi' }, 'REASON_REQUIRED'],
    ['without a refund method', { reason: 'x' }, 'REFUND_METHOD_REQUIRED'],
    ['with a made-up refund method', { reason: 'x', refundMethod: 'efectivo' }, 'REFUND_METHOD_REQUIRED'],
    ['by llave without the llave', { reason: 'x', refundMethod: 'llave', refundMethodDetails: ' ' }, 'REFUND_DETAILS_REQUIRED'],
  ])('is refused %s', async (_, body, code) => {
    given();
    expect(await cancelAs(STUDENT, body)).toMatchObject({ status: 400, body: { code } });
    expect(repo.cancelByUser).not.toHaveBeenCalled();
  });
});

describe('the tutor', () => {
  it('cancels 6 h or more before: the student gets everything back', async () => {
    given({ startTimestamp: inHours(6.1) });
    repo.findPaidPayments.mockResolvedValue([{ id: 'pay_1', amount: '45000', refundAmount: '45000', tutorPayoutAmount: '36000' }]);
    const { status, body } = await cancelAs(TUTOR, { reason: 'Me enfermé' });
    expect(status).toBe(200);
    expect(body).toMatchObject({ waitingForRefund: true, refund: { amount: 45000, percent: 100 } });
    expect(repo.cancelByUser).toHaveBeenCalledWith(expect.objectContaining({ rule: 'Full', userId: TUTOR }));
    // Calico hears it when the student chooses the refund method.
    expect(email.sendSessionCancellationToAdmin).not.toHaveBeenCalled();
  });

  it('cannot under 6 h', async () => {
    given({ startTimestamp: inHours(5.9) });
    expect(await cancelAs(TUTOR, { reason: 'x' })).toMatchObject({ status: 400, body: { code: 'CANCELLATION_DEADLINE_PASSED' } });
  });
});

describe('nobody cancels', () => {
  it.each([
    ['a session that started', { startTimestamp: inHours(-0.1) }, STUDENT, 400, 'CANCELLATION_DEADLINE_PASSED'],
    ['a completed session', { status: 'Completed' }, STUDENT, 400, 'INVALID_STATUS'],
    ['one the student had canceled', { status: 'Canceled', cancelledBy: STUDENT }, STUDENT, 400, 'INVALID_STATUS'],
    ['one with an open no-show report', { noShows: [{ status: 'Reported' }] }, STUDENT, 409, 'NO_SHOW_OPEN'],
    ['the session of someone else', {}, 7, 403, 'FORBIDDEN'],
  ])('%s', async (_, over, who, status, code) => {
    given(over);
    expect(await cancelAs(who, ANSWER)).toMatchObject({ status, body: { code } });
    expect(repo.cancelByUser).not.toHaveBeenCalled();
  });

  it('a session that does not exist, or that changed meanwhile', async () => {
    repo.findById.mockResolvedValue(null);
    expect((await cancelAs(STUDENT, ANSWER)).status).toBe(404);
    given();
    repo.cancelByUser.mockResolvedValue(false);
    expect(await cancelAs(STUDENT, ANSWER)).toMatchObject({ status: 409, body: { code: 'SESSION_CHANGED' } });
    expect(email.sendSessionCancellationToStudent).not.toHaveBeenCalled();
  });

  it('does not lose the cancellation when an email or the calendar fails', async () => {
    given();
    calendar.cancelTutoringSessionEvent.mockRejectedValue(new Error('google'));
    email.sendSessionCancellationToStudent.mockRejectedValue(new Error('brevo'));
    expect((await cancelAs(STUDENT, ANSWER)).status).toBe(200);
  });
});

describe('the student, after the tutor or Calico canceled', () => {
  it.each([['the tutor', TUTOR], ['an admin', 7]])('says how to get the refund when %s canceled', async (_, cancelledBy) => {
    given({ status: 'Canceled', cancelledBy, cancellationRule: 'Full', payments: [paid({ refundStatus: 'Pending', refundAmount: '45000' })] });
    repo.findPaidPayments.mockResolvedValue([{ id: 'pay_1', amount: '45000', refundAmount: '45000', tutorPayoutAmount: '36000' }]);
    const { status, body } = await cancelAs(STUDENT, { refundMethod: 'use_future_session' });
    expect(status).toBe(200);
    expect(body.refund).toEqual({ original: 45000, amount: 45000, percent: 100, method: 'use_future_session', fromPackage: false, hoursReturned: false });
    expect(repo.setRefundMethod).toHaveBeenCalledWith('sess_1', { refundMethod: 'use_future_session', refundMethodDetails: null });
    expect(email.sendSessionCancellationToAdmin).toHaveBeenCalledTimes(1);
  });

  it('has to say which one', async () => {
    given({ status: 'Canceled', cancelledBy: TUTOR });
    expect(await cancelAs(STUDENT, {})).toMatchObject({ status: 400, body: { code: 'REFUND_METHOD_REQUIRED' } });
  });
});
