/**
 * @jest-environment node
 *
 * GET /api/admin/tutors/follow-up — Personas → Seguimiento (plan F9.1).
 */

jest.mock('@/lib/auth/guards');
jest.mock('@/lib/services/tutor-follow-up.service');

const { GET } = require('@/app/api/admin/tutors/follow-up/route');
const { NextResponse } = require('next/server');
const { requireAdminUser } = require('@/lib/auth/guards');
const followUpService = require('@/lib/services/tutor-follow-up.service');

const ADMIN = { sub: 'admin-1', email: 'admin@calico.com' };

function call(query = '') {
  return GET(new Request(`http://localhost/api/admin/tutors/follow-up${query}`));
}

function domainError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

beforeEach(() => {
  jest.clearAllMocks();
  requireAdminUser.mockResolvedValue(ADMIN);
  followUpService.getTutorFollowUp.mockResolvedValue({
    period: { key: 'current', label: '2026-2', from: null, to: null },
    thresholds: { rejected: 5, cancelledOrNoShow: 3 },
    tutors: [{ id: 't1', name: 'Caro', cancelled: 3, reasons: ['cancelledOrNoShow'] }],
  });
});

it('returns the guard response untouched when the caller is not an admin', async () => {
  requireAdminUser.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));

  const response = await call();

  expect(response.status).toBe(403);
  expect(followUpService.getTutorFollowUp).not.toHaveBeenCalled();
});

it('reads the current semester when no period is given', async () => {
  const response = await call();
  const json = await response.json();

  expect(response.status).toBe(200);
  expect(followUpService.getTutorFollowUp).toHaveBeenCalledWith({ period: 'current' });
  expect(json).toMatchObject({ success: true, period: { label: '2026-2' }, tutors: [{ id: 't1' }] });
});

it('passes the period through', async () => {
  await call('?period=all');

  expect(followUpService.getTutorFollowUp).toHaveBeenCalledWith({ period: 'all' });
});

it('answers 400 to an unknown period', async () => {
  followUpService.getTutorFollowUp.mockRejectedValue(domainError('INVALID_PERIOD'));

  const response = await call('?period=week');

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ success: false, error: 'INVALID_PERIOD' });
});

it('answers 500 without leaking the error on anything unexpected', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  followUpService.getTutorFollowUp.mockRejectedValue(new Error('db down: secret detail'));

  const response = await call();
  const json = await response.json();

  expect(response.status).toBe(500);
  expect(json).toEqual({ success: false, error: 'Internal server error' });
  console.error.mockRestore();
});
