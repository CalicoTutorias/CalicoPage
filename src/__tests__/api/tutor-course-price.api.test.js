/**
 * @jest-environment node
 *
 * PUT /api/tutor/courses/[courseId]/price: tutors only, the tutor comes from the
 * JWT, only whole pesos or null get through, and each refusal has its status.
 */
jest.mock('@/lib/auth/guards', () => ({ requireTutor: jest.fn() }));
jest.mock('@/lib/services/academic.service', () => ({ setTutorCoursePrice: jest.fn() }));

const { NextResponse } = require('next/server');
const { requireTutor } = require('@/lib/auth/guards');
const service = require('@/lib/services/academic.service');
const { PUT } = require('@/app/api/tutor/courses/[courseId]/price/route');

const put = async (body) => {
  const res = await PUT(
    new Request('http://localhost/x', { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) }),
    { params: Promise.resolve({ courseId: 'course-1' }) },
  );
  return { status: res.status, ...(await res.json()) };
};

beforeEach(() => {
  jest.clearAllMocks();
  requireTutor.mockResolvedValue({ sub: 'tutor-1' });
  service.setTutorCoursePrice.mockResolvedValue({ courseId: 'course-1', pricePerHour: '50000' });
});

it.each([50000, null])('saves %p for the tutor in the JWT, whatever the body says', async (pricePerHour) => {
  expect(await put({ pricePerHour, tutorId: 'otro' })).toMatchObject({ status: 200, success: true });
  expect(service.setTutorCoursePrice).toHaveBeenCalledWith('tutor-1', 'course-1', pricePerHour);
});

it.each([[{}], [{ pricePerHour: '50000' }], [{ pricePerHour: 50000.5 }], [{ pricePerHour: 0 }], [{ pricePerHour: -1 }], ['no json']])(
  'refuses %j before touching anything', async (body) => {
    expect(await put(body)).toMatchObject({ status: 400, code: 'INVALID_INPUT' });
    expect(service.setTutorCoursePrice).not.toHaveBeenCalled();
  },
);

it('refuses whoever is not an approved tutor', async () => {
  requireTutor.mockResolvedValue(NextResponse.json({ success: false }, { status: 403 }));
  expect((await put({ pricePerHour: 50000 })).status).toBe(403);
  expect(service.setTutorCoursePrice).not.toHaveBeenCalled();
});

it.each([['NOT_FOUND', 404], ['INVALID_STATE', 409], ['NO_PRICE', 409], ['PRICE_OUT_OF_RANGE', 422]])('%s -> %i', async (code, status) => {
  const range = code === 'PRICE_OUT_OF_RANGE' ? { recommended: 45000, min: 40500, max: 56250 } : undefined;
  service.setTutorCoursePrice.mockRejectedValue(Object.assign(new Error(code), { code, range }));
  expect(await put({ pricePerHour: 90000 })).toMatchObject({ status, success: false, code, ...(range && { range }) });
});

it('an unexpected error is a 500 without details', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  service.setTutorCoursePrice.mockRejectedValue(new Error('secret detail'));
  const res = await put({ pricePerHour: 50000 });
  expect(res.status).toBe(500);
  expect(JSON.stringify(res)).not.toContain('secret');
  console.error.mockRestore();
});
