/**
 * @jest-environment node
 *
 * /api/admin/tutors/semester-restart (plan F9.8): admins only, and nothing is
 * deleted without the confirmation.
 */

jest.mock('@/lib/auth/guards', () => ({ requireAdminUser: jest.fn() }));
jest.mock('@/lib/services/semester-restart.service', () => ({ getSemesterStatus: jest.fn(), restartSemester: jest.fn() }));

const { NextResponse } = require('next/server');
const { requireAdminUser } = require('@/lib/auth/guards');
const { getSemesterStatus, restartSemester } = require('@/lib/services/semester-restart.service');
const { GET, POST } = require('@/app/api/admin/tutors/semester-restart/route');

const URL_ = 'http://localhost/api/admin/tutors/semester-restart';
const post = (body) => POST(new Request(URL_, { method: 'POST', body }));

beforeEach(() => {
  jest.clearAllMocks();
  requireAdminUser.mockResolvedValue({ sub: 'admin-1' });
});

it('gives the state of the semester', async () => {
  getSemesterStatus.mockResolvedValue({ last: null, hours: { tutors: 1, blocks: 2 }, total: 3, pending: [] });
  expect(await (await GET(new Request(URL_))).json()).toMatchObject({ success: true, total: 3 });
});

it('restarts it in the name of the admin in the JWT', async () => {
  restartSemester.mockResolvedValue({ tutorCount: 25, blockCount: 203 });
  const res = await post('{"confirm":true,"adminId":"otro"}');
  expect(await res.json()).toEqual({ success: true, tutorCount: 25, blockCount: 203 });
  expect(restartSemester).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'admin-1' }));
});

it.each(['', '{}', '{"confirm":false}', '{"confirm":"true"}'])('without the confirmation (%p) deletes nothing', async (body) => {
  expect((await post(body)).status).toBe(400);
  expect(restartSemester).not.toHaveBeenCalled();
});

it('stops at the guard', async () => {
  requireAdminUser.mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 403 }));
  expect((await post('{"confirm":true}')).status).toBe(403);
  expect((await GET(new Request(URL_))).status).toBe(403);
  expect(restartSemester).not.toHaveBeenCalled();
});

it('answers 409 to a repeated click and 500 without details when it fails', async () => {
  restartSemester.mockRejectedValue(Object.assign(new Error('x'), { code: 'RESTARTED_RECENTLY' }));
  expect((await post('{"confirm":true}')).status).toBe(409);

  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  restartSemester.mockRejectedValue(new Error('secreto'));
  const res = await post('{"confirm":true}');
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain('secreto');
  log.mockRestore();
});
