/**
 * @jest-environment node
 *
 * First steps of a tutor (plan F9.4): which ones count as done, before and
 * after a semester restart (plan F9.8).
 */

jest.mock('@/lib/repositories/tutor-onboarding.repository', () => ({
  findOnboardingFacts: jest.fn(), findActiveTutorsFacts: jest.fn(),
}));
jest.mock('@/lib/repositories/semester-restart.repository', () => ({ findLastRestartAt: jest.fn(), saveCheck: jest.fn() }));
jest.mock('@/lib/services/course-notify.service', () => ({ evaluateTutorAvailabilityNotifications: jest.fn() }));

const { findActiveTutorsFacts, findOnboardingFacts } = require('@/lib/repositories/tutor-onboarding.repository');
const { findLastRestartAt, saveCheck } = require('@/lib/repositories/semester-restart.repository');
const { evaluateTutorAvailabilityNotifications } = require('@/lib/services/course-notify.service');
const { checkOnboardingItem, getTutorOnboarding, listOnboardingProgress } = require('@/lib/services/tutor-onboarding.service');

const CHECKS = ['howToUse', 'principles', 'rules'];
const checkedOn = (date, items = CHECKS) => items.map((item) => ({ item, doneAt: new Date(date) }));
const COMPLETE = {
  onboardingChecks: checkedOn('2027-01-20'),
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

beforeEach(() => {
  jest.clearAllMocks();
  findLastRestartAt.mockResolvedValue(null);
});

it('until the first restart gives the usual six steps, without videos or rules', async () => {
  findOnboardingFacts.mockResolvedValue(COMPLETE);
  expect(await getTutorOnboarding('t1')).toEqual({
    steps: ['courses', 'calendar', 'availability', 'photo', 'bio', 'payoutKey'].map((id) => ({ id, done: true })),
    calendarNeedsReconnect: false,
    restartedAt: null,
  });
  expect(findOnboardingFacts).toHaveBeenCalledWith('t1');
});

it('a brand new tutor, without profile or schedule rows, has everything missing', async () => {
  expect(await missing({
    profilePictureUrl: null, googleCalendarCredential: null, schedule: null, availabilities: [], tutorProfile: null, onboardingChecks: [],
  })).toEqual(['courses', 'calendar', 'availability', 'photo', 'bio', 'payoutKey']);
});

it.each([
  ['courses', { tutorProfile: { ...COMPLETE.tutorProfile, tutorCourses: [] } }],
  ['calendar', { googleCalendarCredential: null, availabilities: [{ source: 'calendar_sync' }] }],
  ['availability', { availabilities: [] }],
  ['photo', { profilePictureUrl: '  ' }],
  ['bio', { tutorProfile: { ...COMPLETE.tutorProfile, bio: ' \n ' } }],
  ['payoutKey', { tutorProfile: { ...COMPLETE.tutorProfile, llave: '' } }],
])('only %s is missing', async (id, facts) => {
  expect(await missing(facts)).toEqual([id]);
});

it.each([
  ['never connected', null],
  ['disconnected by Google', { revokedAt: new Date() }],
])('leaves the calendar out when the schedule was published by hand (%s)', async (_, googleCalendarCredential) => {
  findOnboardingFacts.mockResolvedValue({ ...COMPLETE, googleCalendarCredential });
  const { steps, calendarNeedsReconnect } = await getTutorOnboarding('t1');
  expect(steps.map((s) => s.id)).toEqual(['courses', 'availability', 'photo', 'bio', 'payoutKey']);
  expect(steps.every((s) => s.done)).toBe(true);
  expect(calendarNeedsReconnect).toBe(false);
});

it('a schedule that comes from a calendar Google disconnected asks to reconnect', async () => {
  findOnboardingFacts.mockResolvedValue({
    ...COMPLETE, availabilities: [{ source: 'calendar_sync' }], googleCalendarCredential: { revokedAt: new Date() },
  });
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

describe('after a semester restart', () => {
  beforeEach(() => findLastRestartAt.mockResolvedValue(new Date('2027-07-15T12:00:00Z')));

  it('the videos and the rules come first', async () => {
    findOnboardingFacts.mockResolvedValue(COMPLETE);
    expect((await getTutorOnboarding('t1')).steps.map((s) => s.id))
      .toEqual([...CHECKS, 'courses', 'calendar', 'availability', 'photo', 'bio', 'payoutKey']);
  });

  it('what the tutor checked off before does not count, and the rest does', async () => {
    expect(await missing({ onboardingChecks: checkedOn('2027-07-16', ['howToUse', 'principles']) })).toEqual(['rules']);
    expect(await missing({})).toEqual(CHECKS);
    expect(await missing({ onboardingChecks: checkedOn('2027-07-15T12:00:00Z') })).toEqual([]);
  });

  it('the admin sees what each tutor is missing, without their data', async () => {
    findActiveTutorsFacts.mockResolvedValue([
      { id: 't1', name: 'Ana', email: 'ana@x', ...COMPLETE, availabilities: [] },
      { id: 't2', name: 'Beto', email: 'beto@x', ...COMPLETE, onboardingChecks: checkedOn('2027-07-16') },
    ]);
    expect(await listOnboardingProgress()).toEqual([
      { id: 't1', name: 'Ana', email: 'ana@x', missing: [...CHECKS, 'availability'] },
      { id: 't2', name: 'Beto', email: 'beto@x', missing: [] },
    ]);
  });
});

describe('checking off a video or the rules', () => {
  beforeEach(() => findOnboardingFacts.mockResolvedValue(COMPLETE));

  it('saves it, tells the students who were waiting and answers the steps', async () => {
    expect((await checkOnboardingItem('t1', 'rules')).steps).toHaveLength(6);
    expect(saveCheck).toHaveBeenCalledWith('t1', 'rules');
    expect(evaluateTutorAvailabilityNotifications).toHaveBeenCalledWith('t1');
  });

  it('counts even if telling the students fails', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    evaluateTutorAvailabilityNotifications.mockRejectedValue(new Error('correo'));
    expect(await checkOnboardingItem('t1', 'howToUse')).not.toBeNull();
    log.mockRestore();
  });

  it.each(['photo', 'courses', '', undefined, '__proto__'])('refuses %p, which is not checked off by hand', async (item) => {
    await expect(checkOnboardingItem('t1', item)).rejects.toMatchObject({ code: 'INVALID_ITEM' });
    expect(saveCheck).not.toHaveBeenCalled();
  });
});
