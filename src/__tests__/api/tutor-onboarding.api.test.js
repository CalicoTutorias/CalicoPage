/**
 * @jest-environment node
 *
 * GET and POST /api/tutor/onboarding: tutors only, always the one in the JWT.
 */

jest.mock('@/lib/auth/guards', () => ({ requireTutor: jest.fn() }));
jest.mock('@/lib/services/tutor-onboarding.service', () => ({
  checkOnboardingItem: jest.fn(), getTutorOnboarding: jest.fn(),
}));

const { NextResponse } = require('next/server');
const { requireTutor } = require('@/lib/auth/guards');
const { checkOnboardingItem, getTutorOnboarding } = require('@/lib/services/tutor-onboarding.service');
const { GET, POST } = require('@/app/api/tutor/onboarding/route');

const req = () => new Request('http://localhost/api/tutor/onboarding?tutorId=otro');

beforeEach(() => {
  jest.clearAllMocks();
  requireTutor.mockResolvedValue({ sub: 'tutor-1' });
});

it('gives the steps of the tutor in the JWT, whatever the URL says', async () => {
  const onboarding = { steps: [{ id: 'photo', done: false }], calendarNeedsReconnect: false };
  getTutorOnboarding.mockResolvedValue(onboarding);
  const res = await GET(req());
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ success: true, onboarding });
  expect(getTutorOnboarding).toHaveBeenCalledWith('tutor-1');
});

it('stops at the guard when the user is not a tutor', async () => {
  requireTutor.mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 403 }));
  expect((await GET(req())).status).toBe(403);
  expect(getTutorOnboarding).not.toHaveBeenCalled();
});

it('answers 404 when the user is gone and 500 without details when it fails', async () => {
  getTutorOnboarding.mockResolvedValue(null);
  expect((await GET(req())).status).toBe(404);

  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  getTutorOnboarding.mockRejectedValue(new Error('secreto de la base'));
  const res = await GET(req());
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain('secreto');
  log.mockRestore();
});

describe('POST', () => {
  const post = (body) => POST(new Request('http://localhost/api/tutor/onboarding', { method: 'POST', body }));

  it('checks off the item for the tutor in the JWT, never the one in the body', async () => {
    const onboarding = { steps: [{ id: 'rules', done: true }] };
    checkOnboardingItem.mockResolvedValue(onboarding);
    const res = await post(JSON.stringify({ item: 'rules', tutorId: 'otro' }));
    expect(await res.json()).toEqual({ success: true, onboarding });
    expect(checkOnboardingItem).toHaveBeenCalledWith('tutor-1', 'rules');
  });

  it.each(['', '{}', 'null', '{"item":"photo"}'])('answers 400 to %p', async (body) => {
    checkOnboardingItem.mockRejectedValue(Object.assign(new Error('x'), { code: 'INVALID_ITEM' }));
    expect((await post(body)).status).toBe(400);
  });

  it('stops at the guard', async () => {
    requireTutor.mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 401 }));
    expect((await post('{"item":"rules"}')).status).toBe(401);
    expect(checkOnboardingItem).not.toHaveBeenCalled();
  });
});
