/**
 * @jest-environment node
 *
 * First steps of a tutor (plan F9.4): which ones count as done.
 */

jest.mock('@/lib/repositories/tutor-onboarding.repository', () => ({ findOnboardingFacts: jest.fn() }));

const { findOnboardingFacts } = require('@/lib/repositories/tutor-onboarding.repository');
const { getTutorOnboarding } = require('@/lib/services/tutor-onboarding.service');

const COMPLETE = {
  profilePictureUrl: 'https://s3/foto.png',
  googleCalendarCredential: { revokedAt: null },
  schedule: { calendarSyncMode: null },
  availabilities: [{ source: 'manual' }],
  tutorProfile: { bio: 'Monitor de IP.', llave: '@ana', tutorCourses: [{ courseId: 'c1' }] },
};

const missing = async (facts) => {
  findOnboardingFacts.mockResolvedValue({ ...COMPLETE, ...facts });
  return (await getTutorOnboarding('t1')).steps.filter((s) => !s.done).map((s) => s.id);
};

it('gives the six steps in order, all done for a complete tutor', async () => {
  findOnboardingFacts.mockResolvedValue(COMPLETE);
  expect(await getTutorOnboarding('t1')).toEqual({
    steps: ['courses', 'calendar', 'availability', 'photo', 'bio', 'payoutKey'].map((id) => ({ id, done: true })),
    calendarNeedsReconnect: false,
  });
  expect(findOnboardingFacts).toHaveBeenCalledWith('t1');
});

it('a brand new tutor, without profile or schedule rows, has everything missing', async () => {
  expect(await missing({
    profilePictureUrl: null, googleCalendarCredential: null, schedule: null, availabilities: [], tutorProfile: null,
  })).toEqual(['courses', 'calendar', 'availability', 'photo', 'bio', 'payoutKey']);
});

it.each([
  ['courses', { tutorProfile: { ...COMPLETE.tutorProfile, tutorCourses: [] } }],
  ['calendar', { googleCalendarCredential: null }],
  ['availability', { availabilities: [] }],
  ['photo', { profilePictureUrl: '  ' }],
  ['bio', { tutorProfile: { ...COMPLETE.tutorProfile, bio: ' \n ' } }],
  ['payoutKey', { tutorProfile: { ...COMPLETE.tutorProfile, llave: '' } }],
])('only %s is missing', async (id, facts) => {
  expect(await missing(facts)).toEqual([id]);
});

it('a calendar Google disconnected is missing and asks to reconnect', async () => {
  findOnboardingFacts.mockResolvedValue({ ...COMPLETE, googleCalendarCredential: { revokedAt: new Date() } });
  const { steps, calendarNeedsReconnect } = await getTutorOnboarding('t1');
  expect(steps.find((s) => s.id === 'calendar').done).toBe(false);
  expect(calendarNeedsReconnect).toBe(true);
});

it('in "events = busy" mode the base blocks are not a published schedule', async () => {
  const schedule = { calendarSyncMode: 'busy' };
  expect(await missing({ schedule })).toEqual(['availability']);
  expect(await missing({ schedule, availabilities: [{ source: 'calendar_sync' }] })).toEqual([]);
});

it('gives null for a user that does not exist', async () => {
  findOnboardingFacts.mockResolvedValue(null);
  expect(await getTutorOnboarding('nadie')).toBeNull();
});
