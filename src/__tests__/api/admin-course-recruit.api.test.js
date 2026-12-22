/**
 * @jest-environment node
 *
 * POST /api/admin/courses/[courseId]/recruit-tutors — aviso "pide esta
 * materia" a los tutores de la carrera (plan F9.2).
 */

jest.mock('@/lib/auth/guards');
jest.mock('@/lib/services/course-recruit.service');

const { POST } = require('@/app/api/admin/courses/[courseId]/recruit-tutors/route');
const { NextResponse } = require('next/server');
const { requireAdminUser } = require('@/lib/auth/guards');
const courseRecruitService = require('@/lib/services/course-recruit.service');

const ADMIN = { sub: 'admin-1', email: 'admin@calico.com' };
const URL = 'http://localhost/api/admin/courses/c1/recruit-tutors';

function call(courseId = 'c1') {
  return POST(new Request(URL, { method: 'POST' }), { params: Promise.resolve({ courseId }) });
}

function domainError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

beforeEach(() => {
  jest.clearAllMocks();
  requireAdminUser.mockResolvedValue(ADMIN);
});

it('returns the guard response untouched when the caller is not an admin', async () => {
  requireAdminUser.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));

  const response = await call();

  expect(response.status).toBe(403);
  expect(courseRecruitService.sendCourseRecruitInvites).not.toHaveBeenCalled();
});

it('sends with the admin id from the JWT and returns the batch result', async () => {
  courseRecruitService.sendCourseRecruitInvites.mockResolvedValue({
    course: { id: 'c1', code: 'MATE1214', name: 'Cálculo Integral' },
    waiting: 3,
    sent: [{ userId: 't1', email: 't1@uniandes.edu.co' }],
    failed: [],
    skipped: [{ userId: 't2', reason: 'RECENTLY_INVITED' }],
  });

  const response = await call();
  const json = await response.json();

  expect(response.status).toBe(200);
  expect(json).toMatchObject({ success: true, waiting: 3, course: { code: 'MATE1214' } });
  expect(json.sent).toHaveLength(1);
  expect(json.skipped).toHaveLength(1);
  expect(courseRecruitService.sendCourseRecruitInvites).toHaveBeenCalledWith(
    expect.objectContaining({ courseId: 'c1', adminId: 'admin-1' }),
  );
});

it.each([
  ['EMAIL_TEMPLATE_NOT_CONFIGURED', 503],
  ['COURSE_NOT_FOUND', 404],
  ['NO_WAITING_STUDENTS', 409],
  ['COURSE_HAS_TUTOR', 409],
])('maps %s to %i', async (code, status) => {
  courseRecruitService.sendCourseRecruitInvites.mockRejectedValue(domainError(code));

  const response = await call();
  const json = await response.json();

  expect(response.status).toBe(status);
  expect(json.success).toBe(false);
  if (status !== 503) expect(json.error).toBe(code);
});

it('answers 500 without leaking the error on anything unexpected', async () => {
  courseRecruitService.sendCourseRecruitInvites.mockRejectedValue(new Error('db down: secret detail'));
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

  const response = await call();
  const json = await response.json();
  spy.mockRestore();

  expect(response.status).toBe(500);
  expect(json.error).toBe('Internal server error');
});
