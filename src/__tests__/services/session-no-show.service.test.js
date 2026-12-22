/**
 * @jest-environment node
 *
 * session-no-show.service (plan F7-A): who can report what and when, and that
 * each decision runs the right steps. What each step writes is checked against
 * a real Postgres in src/__integration__/no-show.int.test.js.
 */

jest.mock('@/lib/repositories/session.repository', () => ({ findById: jest.fn() }));
jest.mock('@/lib/repositories/session-no-show.repository', () => ({
  findCurrent: jest.fn(),
  findLastReschedule: jest.fn(),
  listBySession: jest.fn(),
  hasSubmittedReview: jest.fn(),
  isTutorPaid: jest.fn(),
  create: jest.fn(),
  dismiss: jest.fn(),
  confirmStudentAbsent: jest.fn(),
  confirmTutorAbsent: jest.fn(),
  reopen: jest.fn(),
}));
jest.mock('@/lib/services/admin-session-detail.service', () => ({
  cancelSession: jest.fn(), rescheduleSession: jest.fn(), getSessionDetail: jest.fn(),
}));
jest.mock('@/lib/services/notification.service', () => ({ notifyNoShowReported: jest.fn(), notifyNoShowDecided: jest.fn() }));
jest.mock('@/lib/services/admin-audit.service', () => ({
  ADMIN_ACTIONS: { SESSION_NO_SHOW_DECIDE: 'SESSION_NO_SHOW_DECIDE' }, logAction: jest.fn(),
}));
jest.mock('@/lib/services/admin-metrics.service', () => ({ invalidateAllMetrics: jest.fn() }));

const sessionRepo = require('@/lib/repositories/session.repository');
const repo = require('@/lib/repositories/session-no-show.repository');
const detail = require('@/lib/services/admin-session-detail.service');
const notifications = require('@/lib/services/notification.service');
const audit = require('@/lib/services/admin-audit.service');
const service = require('@/lib/services/session-no-show.service');

const START = new Date('2027-02-01T15:00:00.000Z');
const NOW = new Date('2027-02-01T15:20:00.000Z');
const session = (over = {}) => ({
  id: 's1',
  tutorId: 'tutor',
  status: 'Accepted',
  startTimestamp: START,
  endTimestamp: new Date('2027-02-01T16:00:00.000Z'),
  participants: [{ studentId: 'ana' }, { studentId: 'guest' }],
  payments: [{ studentId: 'ana', status: 'paid' }],
  course: { name: 'Cálculo' },
  ...over,
});
const row = (over = {}) => ({ id: 'ns1', status: 'Reported', absentParty: 'Tutor', reportedById: 'ana', resolution: null, note: 'secreto', ...over });

beforeEach(() => {
  jest.resetAllMocks();
  sessionRepo.findById.mockResolvedValue(session());
  repo.findCurrent.mockResolvedValue(null);
  repo.findLastReschedule.mockResolvedValue(null);
  repo.listBySession.mockResolvedValue([row()]);
  repo.hasSubmittedReview.mockResolvedValue(false);
  repo.isTutorPaid.mockResolvedValue(false);
  repo.create.mockImplementation(async (data) => ({ id: 'ns1', status: 'Reported', resolution: null, ...data }));
  for (const fn of ['dismiss', 'confirmStudentAbsent', 'confirmTutorAbsent']) repo[fn].mockResolvedValue(true);
  detail.cancelSession.mockResolvedValue({ calendar: 'deleted', refundPending: true });
  detail.rescheduleSession.mockResolvedValue({ calendar: 'updated' });
  detail.getSessionDetail.mockResolvedValue({ id: 's1' });
});

describe('report', () => {
  it.each([
    ['tutor', 'Student', 'ana'],
    ['ana', 'Tutor', 'tutor'],
  ])('%s reports the other side, who hears it', async (userId, absentParty, told) => {
    const { report } = await service.report({ sessionId: 's1', userId, note: '  esperé  ', now: NOW });

    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 's1', sessionStart: START, tutorId: 'tutor', absentParty, reportedById: userId, note: 'esperé',
    }));
    expect(notifications.notifyNoShowReported).toHaveBeenCalledWith(expect.objectContaining({ userId: told, absentParty }));
    expect(report).toMatchObject({ absentParty, mine: true });
    expect(report).not.toHaveProperty('note');
  });

  it.each([
    ['GUEST_CANNOT_REPORT', () => {}, 'guest', NOW],
    ['FORBIDDEN', () => {}, 'stranger', NOW],
    ['TOO_EARLY', () => {}, 'ana', new Date('2027-02-01T15:14:00.000Z')],
    ['WINDOW_CLOSED', () => {}, 'ana', new Date('2027-02-03T16:01:00.000Z')],
    ['SESSION_NOT_REPORTABLE', () => sessionRepo.findById.mockResolvedValue(session({ status: 'Canceled' })), 'ana', NOW],
    ['ALREADY_REPORTED', () => repo.findCurrent.mockResolvedValue(row()), 'tutor', NOW],
    ['ALREADY_REPORTED', () => repo.create.mockResolvedValue(null), 'tutor', NOW],
    ['SESSION_REVIEWED', () => repo.hasSubmittedReview.mockResolvedValue(true), 'ana', NOW],
    ['TUTOR_ALREADY_PAID', () => repo.isTutorPaid.mockResolvedValue(true), 'ana', NOW],
    ['SESSION_NOT_FOUND', () => sessionRepo.findById.mockResolvedValue(null), 'ana', NOW],
  ])('refuses with %s', async (code, arrange, userId, now) => {
    arrange();
    await expect(service.report({ sessionId: 's1', userId, now })).rejects.toMatchObject({ code });
    expect(service.NO_SHOW_ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
    expect(notifications.notifyNoShowReported).not.toHaveBeenCalled();
  });

  it('refuses a note over 500 characters', async () => {
    await expect(service.report({ sessionId: 's1', userId: 'ana', note: 'x'.repeat(501), now: NOW }))
      .rejects.toMatchObject({ code: 'NOTE_TOO_LONG' });
  });
});

describe('getForSession', () => {
  it('says from when it can be reported while the 15 minutes run', async () => {
    expect(await service.getForSession({ sessionId: 's1', userId: 'ana', now: new Date('2027-02-01T15:05:00.000Z') }))
      .toEqual({ role: 'organizer', report: null, canReport: false, fromPackage: false, opensAt: new Date('2027-02-01T15:15:00.000Z') });
  });

  it('never sends the notes of either side', async () => {
    repo.findCurrent.mockResolvedValue(row({ decisionNote: 'interna' }));
    const res = await service.getForSession({ sessionId: 's1', userId: 'tutor', now: NOW });
    expect(res).toMatchObject({ role: 'tutor', canReport: false, report: { mine: false, absentParty: 'Tutor' } });
    expect(JSON.stringify(res)).not.toMatch(/secreto|interna/);
  });

  it('keeps showing that the session was moved until the new time starts', async () => {
    repo.findLastReschedule.mockResolvedValue(row({ status: 'Confirmed', resolution: 'Reschedule' }));
    const at = (now) => service.getForSession({ sessionId: 's1', userId: 'ana', now: new Date(now) });
    expect((await at('2027-02-01T14:00:00.000Z')).report).toMatchObject({ status: 'Confirmed', resolution: 'Reschedule' });
    // From then on the new time can have a report of its own.
    expect((await at('2027-02-01T15:20:00.000Z'))).toMatchObject({ report: null, canReport: true });
  });

  it('shows on a canceled session only the report that canceled it', async () => {
    sessionRepo.findById.mockResolvedValue(session({ status: 'Canceled' }));
    const get = () => service.getForSession({ sessionId: 's1', userId: 'ana', now: NOW });
    repo.findCurrent.mockResolvedValue(row({ status: 'Confirmed', resolution: 'Refund' }));
    expect(await get()).toMatchObject({ canReport: false, report: { resolution: 'Refund' } });
    repo.findCurrent.mockResolvedValue(row({ status: 'Dismissed' }));
    expect((await get()).report).toBeNull();
  });
});

describe('decide', () => {
  const decide = (over) => service.decide({ sessionId: 's1', adminId: 'admin', now: NOW, ...over });

  it('dismisses without touching the session', async () => {
    await decide({ outcome: 'dismiss', note: ' ok ' });
    expect(repo.dismiss).toHaveBeenCalledWith('ns1', { adminId: 'admin', note: 'ok', now: NOW });
    expect(detail.cancelSession).not.toHaveBeenCalled();
    expect(detail.rescheduleSession).not.toHaveBeenCalled();
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'SESSION_NO_SHOW_DECIDE' }));
  });

  it('splits after Wompi when the student did not come', async () => {
    await decide({ outcome: 'studentAbsent' });
    const { tutorAmountFor } = repo.confirmStudentAbsent.mock.calls[0][0];
    expect(Math.round(tutorAmountFor({ amount: '40500', tutorPayoutBase: '45000', wompiId: 'w1' }))).toBe(21445);
    expect(tutorAmountFor({ amount: '0', tutorPayoutBase: '45000', wompiId: null })).toBe(22500);
  });

  it('cancels charging it to the tutor, with a single notification', async () => {
    const res = await decide({ outcome: 'tutorRefund' });
    expect(repo.confirmTutorAbsent).toHaveBeenCalledWith(expect.objectContaining({ resolution: 'Refund' }));
    expect(detail.cancelSession).toHaveBeenCalledWith(expect.objectContaining({
      requestedBy: 'tutor', trigger: 'TUTOR_NO_SHOW', notifyInApp: false,
    }));
    expect(notifications.notifyNoShowDecided).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ refundPending: true, session: { id: 's1' } });
  });

  it('moves the session to the new time', async () => {
    const startTimestamp = new Date('2027-02-05T15:00:00.000Z');
    await decide({ outcome: 'tutorReschedule', startTimestamp });
    expect(repo.confirmTutorAbsent).toHaveBeenCalledWith(expect.objectContaining({ resolution: 'Reschedule' }));
    expect(detail.rescheduleSession).toHaveBeenCalledWith(expect.objectContaining({ startTimestamp }));
  });

  it('gives the report back when the session could not be moved, and tells nobody', async () => {
    detail.rescheduleSession.mockRejectedValue(Object.assign(new Error('x'), { code: 'SESSION_CONFLICT' }));
    await expect(decide({ outcome: 'tutorReschedule', startTimestamp: START })).rejects.toMatchObject({ code: 'SESSION_CONFLICT' });
    expect(repo.reopen).toHaveBeenCalledWith('ns1', 'Tutor');
    expect(notifications.notifyNoShowDecided).not.toHaveBeenCalled();
    expect(audit.logAction).not.toHaveBeenCalled();
  });

  it.each([
    ['NO_OPEN_REPORT', { outcome: 'dismiss' }, () => repo.listBySession.mockResolvedValue([row({ status: 'Dismissed' })])],
    ['TUTOR_ALREADY_PAID', { outcome: 'studentAbsent' }, () => repo.isTutorPaid.mockResolvedValue(true)],
    ['SESSION_CHANGED', { outcome: 'studentAbsent' }, () => repo.confirmStudentAbsent.mockResolvedValue(false)],
    ['SESSION_CHANGED', { outcome: 'tutorRefund' }, () => repo.confirmTutorAbsent.mockResolvedValue(false)],
    ['START_REQUIRED', { outcome: 'tutorReschedule' }, () => {}],
    ['INVALID_OUTCOME', { outcome: 'other' }, () => {}],
  ])('refuses with %s', async (code, args, arrange) => {
    arrange();
    await expect(decide(args)).rejects.toMatchObject({ code });
    expect(notifications.notifyNoShowDecided).not.toHaveBeenCalled();
  });

  it('still closes the report when the tutor was already paid', async () => {
    repo.isTutorPaid.mockResolvedValue(true);
    await decide({ outcome: 'dismiss' });
    expect(repo.dismiss).toHaveBeenCalled();
  });
});
