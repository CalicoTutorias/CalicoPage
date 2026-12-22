/**
 * @jest-environment node
 *
 * POST /api/admin/sessions/[id]/cancel — Calico cancels a session; with
 * requestedBy 'tutor' it is charged to the tutor (plan F9.1).
 */

jest.mock('@/lib/auth/guards');
jest.mock('@/lib/services/admin-session-detail.service');

const { POST } = require('@/app/api/admin/sessions/[id]/cancel/route');
const { NextResponse } = require('next/server');
const { requireAdminUser } = require('@/lib/auth/guards');
const detailService = require('@/lib/services/admin-session-detail.service');

const ADMIN = { sub: 'admin-1', email: 'admin@calico.com' };
const SESSION_ID = '0b9c2f6e-3a51-4c43-9d1e-2f7a8b6c5d41';

function call(body, id = SESSION_ID) {
  return POST(
    new Request(`http://localhost/api/admin/sessions/${id}/cancel`, { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  requireAdminUser.mockResolvedValue(ADMIN);
  detailService.cancelSession.mockResolvedValue({
    session: { id: SESSION_ID }, calendar: 'deleted', emailsSent: 2, emailsFailed: 0, refundPending: true,
  });
});

it('returns the guard response untouched when the caller is not an admin', async () => {
  requireAdminUser.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));

  const response = await call({ reason: 'El tutor se enfermó' });

  expect(response.status).toBe(403);
  expect(detailService.cancelSession).not.toHaveBeenCalled();
});

it('cancels on behalf of Calico when nobody says who asked', async () => {
  const response = await call({ reason: 'Calico la cancela' });

  expect(response.status).toBe(200);
  expect(detailService.cancelSession).toHaveBeenCalledWith(expect.objectContaining({
    sessionId: SESSION_ID, reason: 'Calico la cancela', requestedBy: 'calico', adminId: 'admin-1',
  }));
});

it('passes a tutor request through, with the admin from the JWT', async () => {
  const response = await call({ reason: 'La tutora canceló', requestedBy: 'tutor' });

  expect(response.status).toBe(200);
  expect(detailService.cancelSession).toHaveBeenCalledWith(expect.objectContaining({
    requestedBy: 'tutor', adminId: 'admin-1',
  }));
});

it('refuses an unknown requester with its own code', async () => {
  const response = await call({ reason: 'La canceló el estudiante', requestedBy: 'student' });

  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({ success: false, error: 'INVALID_REQUESTER' });
  expect(detailService.cancelSession).not.toHaveBeenCalled();
});

it('still refuses a short reason', async () => {
  const response = await call({ reason: 'no', requestedBy: 'tutor' });

  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({ success: false, error: 'INVALID_REASON' });
});

it('maps a business code from the service', async () => {
  const err = new Error('SESSION_CHANGED');
  err.code = 'SESSION_CHANGED';
  detailService.cancelSession.mockRejectedValue(err);

  const response = await call({ reason: 'La tutora canceló', requestedBy: 'tutor' });

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ success: false, error: 'SESSION_CHANGED' });
});
