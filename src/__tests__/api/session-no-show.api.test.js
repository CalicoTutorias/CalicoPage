/**
 * @jest-environment node
 *
 * "No llegó" at the HTTP boundary (plan F7-A):
 *   GET  /api/sessions/[id]/no-show        what the caller sees and can do
 *   POST /api/sessions/[id]/no-show        report that the other side did not come
 *   POST /api/admin/sessions/[id]/no-show  an admin decides the report
 */

jest.mock('@/lib/auth/middleware', () => ({ authenticateRequest: jest.fn() }));
jest.mock('@/lib/auth/guards', () => ({ requireAdminUser: jest.fn() }));
jest.mock('@/lib/auth/rateLimit', () => ({ rateLimit: jest.fn(() => null) }));
jest.mock('@/lib/services/session-no-show.service', () => ({
  // The real map: the statuses below are the ones the page will get.
  NO_SHOW_ERROR_STATUS: jest.requireActual('@/lib/services/session-no-show.service').NO_SHOW_ERROR_STATUS,
  getForSession: jest.fn(),
  report: jest.fn(),
  decide: jest.fn(),
}));

const { NextResponse } = require('next/server');
const { authenticateRequest } = require('@/lib/auth/middleware');
const { requireAdminUser } = require('@/lib/auth/guards');
const { rateLimit } = require('@/lib/auth/rateLimit');
const service = require('@/lib/services/session-no-show.service');
const userRoute = require('@/app/api/sessions/[id]/no-show/route');
const adminRoute = require('@/app/api/admin/sessions/[id]/no-show/route');

const SESSION_ID = '0b9c2f6e-3a51-4c43-9d1e-2f7a8b6c5d41';
const denied = (status) => NextResponse.json({ error: 'denied' }, { status });
const coded = (code) => Object.assign(new Error(code), { code });

function request(path, body) {
  const init = body === undefined
    ? {}
    : { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) };
  return new Request(`http://localhost${path}`, init);
}
const ctx = (id = SESSION_ID) => ({ params: Promise.resolve({ id }) });
const get = () => userRoute.GET(request(`/api/sessions/${SESSION_ID}/no-show`), ctx());
const report = (body = {}) => userRoute.POST(request(`/api/sessions/${SESSION_ID}/no-show`, body), ctx());
const decide = (body, id = SESSION_ID) => adminRoute.POST(request(`/api/admin/sessions/${id}/no-show`, body), ctx(id));

let consoleError;
beforeEach(() => {
  jest.clearAllMocks();
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  authenticateRequest.mockResolvedValue({ sub: 'user-1' });
  requireAdminUser.mockResolvedValue({ sub: 'admin-1' });
  rateLimit.mockReturnValue(null);
  service.getForSession.mockResolvedValue({ role: 'tutor', report: null, canReport: true, opensAt: null });
  service.report.mockResolvedValue({ report: { status: 'Reported' } });
  service.decide.mockResolvedValue({ session: { id: SESSION_ID } });
});
afterEach(() => consoleError.mockRestore());

describe('GET /api/sessions/[id]/no-show', () => {
  it('needs a logged-in user', async () => {
    authenticateRequest.mockResolvedValue(denied(401));
    expect((await get()).status).toBe(401);
    expect(service.getForSession).not.toHaveBeenCalled();
  });

  it('asks as the caller and is never cached', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ success: true, role: 'tutor', report: null, canReport: true, opensAt: null });
    expect(service.getForSession).toHaveBeenCalledWith({ sessionId: SESSION_ID, userId: 'user-1' });
  });

  it('refuses someone outside the session', async () => {
    service.getForSession.mockRejectedValue(coded('FORBIDDEN'));
    const res = await get();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ success: false, error: 'FORBIDDEN' });
  });
});

describe('POST /api/sessions/[id]/no-show', () => {
  it('needs a logged-in user', async () => {
    authenticateRequest.mockResolvedValue(denied(401));
    expect((await report()).status).toBe(401);
    expect(service.report).not.toHaveBeenCalled();
  });

  it('takes who reports from the JWT and ignores who the body says is missing', async () => {
    const res = await report({ note: 'Esperé 20 minutos', userId: 'other', absentParty: 'Tutor' });
    expect(res.status).toBe(201);
    expect(service.report).toHaveBeenCalledWith({ sessionId: SESSION_ID, userId: 'user-1', note: 'Esperé 20 minutos' });
  });

  it.each([['no note', {}], ['a null note', { note: null }], ['a body that is not JSON', 'nope']])(
    'accepts %s', async (_label, body) => {
      expect((await report(body)).status).toBe(201);
      expect(service.report).toHaveBeenCalledWith(expect.objectContaining({ note: null }));
    },
  );

  it('refuses a note that is not text or is far too long', async () => {
    for (const note of [42, 'a'.repeat(1001)]) {
      const res = await report({ note });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ success: false, error: 'NOTE_TOO_LONG' });
    }
    expect(service.report).not.toHaveBeenCalled();
  });

  it('stops at the rate limit, counted per user', async () => {
    rateLimit.mockReturnValue(denied(429));
    expect((await report()).status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith('no-show-report:user-1', expect.any(Object));
    expect(service.report).not.toHaveBeenCalled();
  });

  it.each([
    ['SESSION_NOT_FOUND', 404], ['GUEST_CANNOT_REPORT', 403], ['TOO_EARLY', 409], ['WINDOW_CLOSED', 409],
    ['SESSION_REVIEWED', 409], ['TUTOR_ALREADY_PAID', 409], ['ALREADY_REPORTED', 409],
  ])('answers %s with %i', async (code, status) => {
    service.report.mockRejectedValue(coded(code));
    const res = await report();
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ success: false, error: code });
  });

  it('does not leak an unexpected error', async () => {
    service.report.mockRejectedValue(new Error('column "x" does not exist'));
    const res = await report();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'INTERNAL_ERROR' });
  });
});

describe('POST /api/admin/sessions/[id]/no-show', () => {
  it('returns the guard response untouched when the caller is not an admin', async () => {
    requireAdminUser.mockResolvedValue(denied(403));
    expect((await decide({ outcome: 'dismiss' })).status).toBe(403);
    expect(service.decide).not.toHaveBeenCalled();
  });

  it.each(['studentAbsent', 'tutorRefund', 'dismiss'])('decides %s with the admin from the JWT', async (outcome) => {
    const res = await decide({ outcome, note: '  Hablé con ambos  ', adminId: 'other' });
    expect(res.status).toBe(200);
    expect(service.decide).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: SESSION_ID, outcome, startTimestamp: null, note: 'Hablé con ambos', adminId: 'admin-1',
    }));
  });

  it('passes the new time as a date', async () => {
    await decide({ outcome: 'tutorReschedule', startTimestamp: '2027-02-01T15:00:00.000Z' });
    expect(service.decide).toHaveBeenCalledWith(expect.objectContaining({
      outcome: 'tutorReschedule', startTimestamp: new Date('2027-02-01T15:00:00.000Z'), note: null,
    }));
  });

  it.each([
    ['no outcome', {}],
    ['an unknown outcome', { outcome: 'refundHalf' }],
    ['a date that is not one', { outcome: 'tutorReschedule', startTimestamp: 'mañana' }],
    ['a note over the limit', { outcome: 'dismiss', note: 'a'.repeat(501) }],
    ['a body that is not JSON', 'nope'],
  ])('refuses %s', async (_label, body) => {
    const res = await decide(body);
    expect(res.status).toBe(422);
    expect(service.decide).not.toHaveBeenCalled();
  });

  it('refuses an id that is not one', async () => {
    const res = await decide({ outcome: 'dismiss' }, 'abc');
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ success: false, error: 'INVALID_SESSION_ID' });
  });

  it.each([
    ['NO_OPEN_REPORT', 409], ['TUTOR_ALREADY_PAID', 409], ['START_REQUIRED', 422], ['START_IN_PAST', 400],
    ['SESSION_CONFLICT', 409],
  ])('answers %s with %i', async (code, status) => {
    service.decide.mockRejectedValue(coded(code));
    const res = await decide({ outcome: 'dismiss' });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ success: false, error: code });
  });
});
