/**
 * @jest-environment node
 *
 * Unit tests for src/lib/services/event.service.js: the public reads
 * (listing, detail page, OG metadata), "my events" and the tutor list.
 * The one secret is meetingUrl: only a Confirmed registrant of a
 * non-canceled event and the event's tutors may ever see it.
 * Repositories and isAdmin are mocked; event-pricing is REAL.
 */

jest.mock('@/lib/repositories/event.repository', () => ({
  findManyPublic: jest.fn(),
  findPublicBySlug: jest.fn(),
  findManyForTutor: jest.fn(),
  adminStatsByEvent: jest.fn(),
  findPastPublic: jest.fn(),
  publicResultsByEvent: jest.fn(),
  findPublicComments: jest.fn(),
}));
jest.mock('@/lib/repositories/event-registration.repository', () => ({
  earlyBirdUsageByEvent: jest.fn(),
  countEarlyBirdUsage: jest.fn(),
  findViewerRegistration: jest.fn(),
  findUserRegistrations: jest.fn(),
}));
jest.mock('@/lib/repositories/event-material.repository', () => ({ countByEvent: jest.fn() }));
jest.mock('@/lib/repositories/material-rating.repository', () => ({ summariesByEvent: jest.fn() }));
jest.mock('@/lib/auth/guards', () => ({ isAdmin: jest.fn() }));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { client: 'prisma' } }));

const eventRepo = require('@/lib/repositories/event.repository');
const regRepo = require('@/lib/repositories/event-registration.repository');
const materialRepo = require('@/lib/repositories/event-material.repository');
const ratingRepo = require('@/lib/repositories/material-rating.repository');
const { isAdmin } = require('@/lib/auth/guards');
const prisma = require('@/lib/prisma').default;
const service = require('@/lib/services/event.service');

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = new Date('2026-10-03T15:00:00.000Z');
const START = new Date(NOW.getTime() + 48 * HOUR);
const END = new Date(START.getTime() + 2 * HOUR);
const MEET = 'https://meet.google.com/abc-defg-hij';

/** Prisma row as read with EVENT_PUBLIC_INCLUDE. */
function stored(overrides = {}) {
  return {
    id: 'e1',
    slug: 'repaso-x',
    title: 'Repaso X',
    description: 'Repaso del primer parcial',
    coverImageUrl: 'https://cdn.example.com/event-images/x.png',
    courseId: 'c1',
    startsAt: START,
    endsAt: END,
    modality: 'Virtual',
    autoMeet: true,
    meetingUrl: MEET,
    location: null,
    googleCalendarEventId: 'gcal-secret-123',
    price: '20000.00',
    earlyBirdSlots: 5,
    earlyBirdPercent: 10,
    isListed: true,
    status: 'Published',
    createdById: 'admin-1',
    course: { id: 'c1', name: 'Cálculo', code: 'MATE1203' },
    tutors: [
      {
        eventId: 'e1',
        tutorId: 't1',
        position: 0,
        tutor: { id: 't1', name: 'Tutor Uno', profilePictureUrl: null, tutorProfile: { review: '4.50', numReview: 12 } },
      },
    ],
    ...overrides,
  };
}

function registration(overrides = {}) {
  return {
    id: 'r1',
    eventId: 'e1',
    userId: 'u1',
    status: 'Confirmed',
    earlyBird: true,
    listPrice: '20000.00',
    discountAmount: '2000.00',
    finalAmount: '18000.00',
    confirmedAt: new Date(NOW.getTime() - HOUR),
    refundMethodDetails: 'secret-account',
    surveyResponses: [],
    ...overrides,
  };
}

const notFound = expect.objectContaining({ code: 'EVENT_NOT_FOUND' });

beforeEach(() => {
  jest.clearAllMocks();
  regRepo.earlyBirdUsageByEvent.mockResolvedValue(new Map());
  materialRepo.countByEvent.mockResolvedValue(0);
  isAdmin.mockResolvedValue(false);
});

// ─── listPublicEvents ────────────────────────────────────────────────────

describe('listPublicEvents', () => {
  it('asks the repository for the public slice (limit 50) and returns the exact public shape', async () => {
    eventRepo.findManyPublic.mockResolvedValue([stored()]);
    regRepo.earlyBirdUsageByEvent.mockResolvedValue(new Map([['e1', 3]]));

    const result = await service.listPublicEvents({ now: NOW });

    expect(eventRepo.findManyPublic).toHaveBeenCalledWith({ now: NOW, take: 50 });
    expect(regRepo.earlyBirdUsageByEvent).toHaveBeenCalledWith(['e1'], 30);
    expect(result).toEqual([
      {
        id: 'e1',
        slug: 'repaso-x',
        title: 'Repaso X',
        description: 'Repaso del primer parcial',
        coverImageUrl: 'https://cdn.example.com/event-images/x.png',
        startsAt: START,
        endsAt: END,
        timeTbc: false,
        durationHours: null,
        sessions: null,
        modality: 'Virtual',
        location: null,
        price: 20000,
        earlyBird: { slots: 5, percent: 10, remaining: 2, discountedPrice: 18000 },
        status: 'Published',
        isListed: true,
        requiresApproval: false,
        registrationOpen: true,
        hasEnded: false,
        course: { id: 'c1', name: 'Cálculo', code: 'MATE1203' },
        tutors: [{ id: 't1', name: 'Tutor Uno', profilePictureUrl: null, verifiedUniversity: null, rating: 4.5, numReview: 12 }],
      },
    ]);
  });

  it('exposes the days of a multi-day repaso (and never a lone or malformed list)', async () => {
    const sessions = [
      { startsAt: START.toISOString(), endsAt: END.toISOString(), durationHours: null },
      { startsAt: new Date(START.getTime() + 48 * HOUR).toISOString(), endsAt: new Date(END.getTime() + 48 * HOUR).toISOString(), durationHours: null },
    ];
    eventRepo.findManyPublic.mockResolvedValue([
      stored({ sessions }),
      stored({ id: 'e2', slug: 'uno', sessions: [sessions[0]] }),
      stored({ id: 'e3', slug: 'roto', sessions: { not: 'a list' } }),
    ]);

    const [multi, single, broken] = await service.listPublicEvents({ now: NOW });

    expect(multi.sessions).toEqual(sessions);
    expect(single.sessions).toBeNull();
    expect(broken.sessions).toBeNull();
  });

  it('never leaks meetingUrl or the calendar id', async () => {
    eventRepo.findManyPublic.mockResolvedValue([stored(), stored({ id: 'e2', slug: 'otro' })]);

    const result = await service.listPublicEvents({ now: NOW });

    const json = JSON.stringify(result);
    expect(json.includes('meet.google')).toBe(false);
    expect(json.includes('gcal-secret-123')).toBe(false);
    for (const item of result) {
      expect(item).not.toHaveProperty('meetingUrl');
      expect(item).not.toHaveProperty('googleCalendarEventId');
    }
  });

  it('clamps remaining at 0 and has no early-bird block (nor count) for events without one', async () => {
    eventRepo.findManyPublic.mockResolvedValue([
      stored(),
      stored({ id: 'e2', earlyBirdSlots: null, earlyBirdPercent: null }),
      stored({ id: 'e3', price: '0.00', earlyBirdSlots: null, earlyBirdPercent: null }),
    ]);
    regRepo.earlyBirdUsageByEvent.mockResolvedValue(new Map([['e1', 7]]));

    const [withEb, withoutEb, free] = await service.listPublicEvents({ now: NOW });

    expect(regRepo.earlyBirdUsageByEvent).toHaveBeenCalledWith(['e1'], 30);
    expect(withEb.earlyBird).toEqual({ slots: 5, percent: 10, remaining: 0, discountedPrice: 18000 });
    expect(withoutEb.earlyBird).toBeNull();
    expect(free).toMatchObject({ price: 0, earlyBird: null });
  });

  it('shows the location only for in-person events', async () => {
    eventRepo.findManyPublic.mockResolvedValue([
      stored({ modality: 'InPerson', location: 'ML-603', meetingUrl: null }),
      stored({ id: 'e2', location: 'should not show' }),
    ]);

    const [inPerson, virtual] = await service.listPublicEvents({ now: NOW });

    expect(inPerson.location).toBe('ML-603');
    expect(virtual.location).toBeNull();
  });
});

// ─── getPublicEvent ──────────────────────────────────────────────────────

describe('getPublicEvent', () => {
  beforeEach(() => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored());
    regRepo.findViewerRegistration.mockResolvedValue(registration());
  });

  it('404s unknown slugs', async () => {
    eventRepo.findPublicBySlug.mockResolvedValue(null);
    await expect(service.getPublicEvent({ slug: 'nope', viewerId: null, now: NOW })).rejects.toEqual(notFound);
  });

  it('404s a Draft for anonymous viewers and non-admins; admins preview it', async () => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored({ status: 'Draft' }));

    await expect(service.getPublicEvent({ slug: 'repaso-x', viewerId: null, now: NOW })).rejects.toEqual(notFound);
    expect(isAdmin).not.toHaveBeenCalled();

    await expect(service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: NOW })).rejects.toEqual(notFound);
    expect(isAdmin).toHaveBeenCalledWith('u1');

    isAdmin.mockResolvedValue(true);
    const { event } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'admin-1', now: NOW });
    expect(event.status).toBe('Draft');
    expect(event.registrationOpen).toBe(false);
  });

  it('returns a hidden (isListed=false) published event by slug', async () => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored({ isListed: false }));

    const { event } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: null, now: NOW });

    expect(event).toMatchObject({ id: 'e1', isListed: false, registrationOpen: true });
    expect(eventRepo.findPublicBySlug).toHaveBeenCalledWith('repaso-x');
  });

  it('never exposes the attendance code, not even to a registered viewer', async () => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored({ attendanceCode: 'secret-code' }));

    const anonymous = await service.getPublicEvent({ slug: 'repaso-x', viewerId: null, now: NOW });
    const viewer = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: NOW });

    expect(JSON.stringify(anonymous)).not.toContain('secret-code');
    expect(JSON.stringify(viewer)).not.toContain('secret-code');
  });

  it('anonymous viewers get no myRegistration and no secret anywhere', async () => {
    const result = await service.getPublicEvent({ slug: 'repaso-x', viewerId: null, now: NOW });

    expect(result.myRegistration).toBeNull();
    expect(regRepo.findViewerRegistration).not.toHaveBeenCalled();
    expect(JSON.stringify(result).includes('meet.google')).toBe(false);
  });

  it('a Confirmed registrant gets the meeting link and the exact registration shape', async () => {
    const result = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: NOW });

    expect(regRepo.findViewerRegistration).toHaveBeenCalledWith('e1', 'u1');
    expect(result.event).not.toHaveProperty('meetingUrl');
    expect(result.myRegistration).toEqual({
      status: 'Confirmed',
      earlyBird: true,
      finalAmount: 18000,
      confirmedAt: new Date(NOW.getTime() - HOUR),
      canCancel: true,
      refundable: true,
      surveyStatus: 'none',
      surveySession: null,
      surveySessions: null,
      attended: null,
      meetingUrl: MEET,
      whatsappUrl: null,
      materials: { count: 0, unlocked: false },
    });
  });

  it('shows the WhatsApp group only to a Confirmed registrant, never on the public event', async () => {
    const WA = 'https://chat.whatsapp.com/abc';
    eventRepo.findPublicBySlug.mockResolvedValue(stored({ meetingUrl: null, whatsappUrl: WA }));
    regRepo.findViewerRegistration.mockResolvedValue(registration());
    materialRepo.countByEvent.mockResolvedValue(0);

    const confirmed = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: NOW });
    expect(confirmed.event).not.toHaveProperty('whatsappUrl');
    expect(confirmed.myRegistration).toMatchObject({ meetingUrl: null, whatsappUrl: WA });

    regRepo.findViewerRegistration.mockResolvedValue(registration({ status: 'PendingApproval' }));
    const pending = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: NOW });
    expect(pending.myRegistration.whatsappUrl).toBeNull();

    const anonymous = await service.getPublicEvent({ slug: 'repaso-x', now: NOW });
    expect(anonymous.myRegistration).toBeNull();
    expect(JSON.stringify(anonymous)).not.toContain(WA);
  });

  describe('approval events (requiresApproval)', () => {
    beforeEach(() => {
      eventRepo.findPublicBySlug.mockResolvedValue(stored({ requiresApproval: true, earlyBirdSlots: null, earlyBirdPercent: null }));
    });

    it('flags the event and keeps the link from a pending request, which can be withdrawn but is never refundable', async () => {
      regRepo.findViewerRegistration.mockResolvedValue(registration({ status: 'PendingApproval', earlyBird: false, finalAmount: '20000.00', confirmedAt: null }));

      const { event, myRegistration } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: NOW });

      expect(event.requiresApproval).toBe(true);
      expect(myRegistration).toMatchObject({
        status: 'PendingApproval', canCancel: true, refundable: false, meetingUrl: null, surveyStatus: 'none', materials: null,
      });
      expect(materialRepo.countByEvent).not.toHaveBeenCalled();
    });

    it('a Rejected registrant cannot cancel and gets no link', async () => {
      regRepo.findViewerRegistration.mockResolvedValue(registration({ status: 'Rejected' }));

      const { myRegistration } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: NOW });

      expect(myRegistration).toMatchObject({ status: 'Rejected', canCancel: false, refundable: false, meetingUrl: null, materials: null });
    });
  });

  describe('study material', () => {
    it('a Confirmed registrant sees the file count, locked until the survey is answered', async () => {
      materialRepo.countByEvent.mockResolvedValue(3);

      const before = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: END });
      expect(materialRepo.countByEvent).toHaveBeenCalledWith('e1');
      expect(before.myRegistration).toMatchObject({ surveyStatus: 'pending', materials: { count: 3, unlocked: false } });

      regRepo.findViewerRegistration.mockResolvedValue(registration({ surveyResponses: [{ sessionIndex: 0, attended: true }] }));
      const after = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: END });
      expect(after.myRegistration.materials).toEqual({ count: 3, unlocked: true });
    });

    it('attended is true when any answered session says so, false when none does', async () => {
      regRepo.findViewerRegistration.mockResolvedValue(registration({ surveyResponses: [{ sessionIndex: 0, attended: false }] }));
      expect((await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: END })).myRegistration.attended).toBe(false);
    });

    it('anyone not Confirmed gets materials null and no count is run', async () => {
      regRepo.findViewerRegistration.mockResolvedValue(registration({ status: 'Canceled', surveyResponses: [{ sessionIndex: 0, attended: true }] }));

      const { myRegistration } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: END });

      expect(myRegistration.materials).toBeNull();
      expect(materialRepo.countByEvent).not.toHaveBeenCalled();
    });
  });

  describe('early-bird quote for the viewer (same rule as checkout: their own row is not counted)', () => {
    // One slot, held by `holder` with a fresh PendingPayment early-bird row.
    beforeEach(() => {
      eventRepo.findPublicBySlug.mockResolvedValue(stored({ earlyBirdSlots: 1 }));
      regRepo.earlyBirdUsageByEvent.mockResolvedValue(new Map([['e1', 1]]));
      regRepo.countEarlyBirdUsage.mockImplementation(async (_tx, { excludeUserId }) => (excludeUserId === 'holder' ? 0 : 1));
    });

    it('the holder of a fresh hold still sees the slot and the discounted price checkout will charge', async () => {
      regRepo.findViewerRegistration.mockResolvedValue(registration({ userId: 'holder', status: 'PendingPayment' }));

      const { event } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'holder', now: NOW });

      expect(regRepo.countEarlyBirdUsage).toHaveBeenCalledWith(prisma, { eventId: 'e1', excludeUserId: 'holder', holdMinutes: 30 });
      expect(regRepo.earlyBirdUsageByEvent).not.toHaveBeenCalled();
      expect(event.earlyBird).toEqual({ slots: 1, percent: 10, remaining: 1, discountedPrice: 18000 });
    });

    it('another logged-in viewer sees no slot left', async () => {
      regRepo.findViewerRegistration.mockResolvedValue(null);

      const { event } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u2', now: NOW });

      expect(regRepo.countEarlyBirdUsage).toHaveBeenCalledWith(prisma, { eventId: 'e1', excludeUserId: 'u2', holdMinutes: 30 });
      expect(event.earlyBird.remaining).toBe(0);
    });

    it('anonymous viewers keep the batch count (no viewer to exclude)', async () => {
      const { event } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: null, now: NOW });

      expect(regRepo.earlyBirdUsageByEvent).toHaveBeenCalledWith(['e1'], 30);
      expect(regRepo.countEarlyBirdUsage).not.toHaveBeenCalled();
      expect(event.earlyBird.remaining).toBe(0);
    });

    it('an event without early-bird runs no count for a viewer', async () => {
      eventRepo.findPublicBySlug.mockResolvedValue(stored({ earlyBirdSlots: null, earlyBirdPercent: null }));

      const { event } = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u2', now: NOW });

      expect(regRepo.countEarlyBirdUsage).not.toHaveBeenCalled();
      expect(event.earlyBird).toBeNull();
    });
  });

  it.each([
    ['PendingPayment registration', { status: 'PendingPayment' }, {}],
    ['Rejected registration', { status: 'Rejected' }, {}],
    ['Canceled registration', { status: 'Canceled' }, {}],
    ['Confirmed on a Canceled event', {}, { status: 'Canceled' }],
  ])('%s → meetingUrl null and nothing leaks', async (_label, regOverrides, eventOverrides) => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored(eventOverrides));
    regRepo.findViewerRegistration.mockResolvedValue(registration(regOverrides));

    const result = await service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now: NOW });

    expect(result.myRegistration.meetingUrl).toBeNull();
    expect(result.myRegistration.canCancel).toBe(false);
    expect(JSON.stringify(result).includes('meet.google')).toBe(false);
  });

  describe('field rules around 6 h, the start and the end', () => {
    const view = async (now, regOverrides = {}, eventOverrides = {}) => {
      eventRepo.findPublicBySlug.mockResolvedValue(stored(eventOverrides));
      regRepo.findViewerRegistration.mockResolvedValue(registration(regOverrides));
      return service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now });
    };

    it('exactly 6 h before start: cancellable and refundable', async () => {
      const { myRegistration } = await view(new Date(START.getTime() - 6 * HOUR));
      expect(myRegistration).toMatchObject({ canCancel: true, refundable: true });
    });

    it('5 h 59 min before start: cancellable, not refundable', async () => {
      const { myRegistration } = await view(new Date(START.getTime() - 6 * HOUR + MIN));
      expect(myRegistration).toMatchObject({ canCancel: true, refundable: false });
    });

    it('free registration: cancellable, never refundable', async () => {
      const { myRegistration } = await view(NOW, { finalAmount: '0.00', earlyBird: false });
      expect(myRegistration).toMatchObject({ canCancel: true, refundable: false, finalAmount: 0 });
    });

    it('at the start: still open to sign up, not cancellable, survey not yet open', async () => {
      const { event, myRegistration } = await view(START);
      expect(event).toMatchObject({ registrationOpen: true, hasEnded: false });
      expect(myRegistration).toMatchObject({ canCancel: false, refundable: false, surveyStatus: 'none' });
    });

    it('just before the end: survey still none, sign-ups still open', async () => {
      const { event, myRegistration } = await view(new Date(END.getTime() - 1));
      expect(event.registrationOpen).toBe(true);
      expect(myRegistration.surveyStatus).toBe('none');
    });

    it('at the end: pending without a response, submitted with one', async () => {
      const pending = await view(END);
      expect(pending.event.hasEnded).toBe(true);
      expect(pending.myRegistration.surveyStatus).toBe('pending');

      const submitted = await view(END, { surveyResponses: [{ sessionIndex: 0, attended: true }] });
      expect(submitted.myRegistration.surveyStatus).toBe('submitted');
    });

    it('ended but not Confirmed: survey none', async () => {
      const { myRegistration } = await view(END, { status: 'PendingPayment' });
      expect(myRegistration.surveyStatus).toBe('none');
    });
  });
});

describe('getPublicEvent on a multi-day repaso (one survey per day, one material package)', () => {
  const DAY1 = { startsAt: START.toISOString(), endsAt: new Date(START.getTime() + 3 * HOUR).toISOString(), durationHours: null };
  const DAY2_START = new Date(START.getTime() + 24 * HOUR);
  const DAY2 = { startsAt: DAY2_START.toISOString(), endsAt: new Date(DAY2_START.getTime() + 3 * HOUR).toISOString(), durationHours: null };
  const BETWEEN = new Date(START.getTime() + 5 * HOUR);
  const AFTER = new Date(DAY2_START.getTime() + 4 * HOUR);
  const answered = (...days) => registration({ surveyResponses: days.map((sessionIndex) => ({ sessionIndex, attended: true })) });
  const view = (now) => service.getPublicEvent({ slug: 'repaso-x', viewerId: 'u1', now });

  beforeEach(() => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored({ sessions: [DAY1, DAY2], endsAt: new Date(DAY2.endsAt) }));
    materialRepo.countByEvent.mockResolvedValue(2);
  });

  it('between the days: day 1 survey pending, material locked; the event has not ended', async () => {
    regRepo.findViewerRegistration.mockResolvedValue(answered());
    const { event, myRegistration } = await view(BETWEEN);

    expect(event.hasEnded).toBe(false);
    expect(myRegistration).toMatchObject({
      surveyStatus: 'pending',
      surveySession: 0,
      surveySessions: [{ index: 0, status: 'pending' }, { index: 1, status: 'locked' }],
      materials: { count: 2, unlocked: false },
    });
  });

  it('between the days with the day 1 survey: material open', async () => {
    regRepo.findViewerRegistration.mockResolvedValue(answered(0));
    const { myRegistration } = await view(BETWEEN);
    expect(myRegistration).toMatchObject({ surveyStatus: 'submitted', surveySession: null, materials: { count: 2, unlocked: true } });
  });

  it('after day 2: locked again until the day 2 survey is answered', async () => {
    regRepo.findViewerRegistration.mockResolvedValue(answered(0));
    const locked = await view(AFTER);
    expect(locked.myRegistration).toMatchObject({ surveyStatus: 'pending', surveySession: 1, materials: { count: 2, unlocked: false } });

    regRepo.findViewerRegistration.mockResolvedValue(answered(0, 1));
    const open = await view(AFTER);
    expect(open.myRegistration).toMatchObject({ surveyStatus: 'submitted', surveySession: null, materials: { count: 2, unlocked: true } });
  });

  it('after day 2 without any survey: day 1 is asked first', async () => {
    regRepo.findViewerRegistration.mockResolvedValue(answered());
    expect((await view(AFTER)).myRegistration.surveySession).toBe(0);
  });
});

// ─── getMyEvents ─────────────────────────────────────────────────────────

describe('getMyEvents', () => {
  it('returns Confirmed and Canceled rows with the event summary; the link only for Confirmed on live events', async () => {
    regRepo.findUserRegistrations.mockResolvedValue([
      { ...registration({ id: 'r1' }), event: stored() },
      { ...registration({ id: 'r2', status: 'Canceled' }), event: stored({ id: 'e2', slug: 'b' }) },
      { ...registration({ id: 'r3' }), event: stored({ id: 'e3', slug: 'c', status: 'Canceled' }) },
    ]);

    const result = await service.getMyEvents('u1', NOW);

    expect(regRepo.findUserRegistrations).toHaveBeenCalledWith('u1');
    expect(result.map((r) => [r.id, r.status, r.meetingUrl])).toEqual([
      ['r1', 'Confirmed', MEET],
      ['r2', 'Canceled', null],
      ['r3', 'Confirmed', null],
    ]);
    expect(result[0]).toMatchObject({ canCancel: true, refundable: true, surveyStatus: 'none', finalAmount: 18000 });
    expect(result[0].event).toMatchObject({ id: 'e1', slug: 'repaso-x', title: 'Repaso X', registrationOpen: true });
    for (const r of result) {
      expect(r.event).not.toHaveProperty('meetingUrl');
      expect(r).not.toHaveProperty('refundMethodDetails');
    }
  });
});

// ─── getTutorEvents ──────────────────────────────────────────────────────

describe('getTutorEvents', () => {
  it('returns the tutor\'s Published and Canceled events with confirmedCount and the meeting link', async () => {
    eventRepo.findManyForTutor.mockResolvedValue([stored(), stored({ id: 'e2', slug: 'b', status: 'Canceled' })]);
    eventRepo.adminStatsByEvent.mockResolvedValue(new Map([
      ['e1', { confirmed: 7, pending: 1, canceled: 0, responses: 0 }],
      ['e2', { confirmed: 0, pending: 0, canceled: 3, responses: 0 }],
    ]));
    ratingRepo.summariesByEvent.mockResolvedValue(new Map([['e1', { average: 4.5, count: 4 }]]));

    const result = await service.getTutorEvents('t1', NOW);

    expect(eventRepo.findManyForTutor).toHaveBeenCalledWith('t1');
    expect(eventRepo.adminStatsByEvent).toHaveBeenCalledWith(['e1', 'e2']);
    expect(result.map((e) => [e.id, e.status, e.confirmedCount, e.meetingUrl])).toEqual([
      ['e1', 'Published', 7, MEET],
      ['e2', 'Canceled', 0, MEET],
    ]);
    expect(result[0]).toMatchObject({ slug: 'repaso-x', registrationOpen: true, hasEnded: false });
    expect(result[0]).not.toHaveProperty('googleCalendarEventId');
    // F8.8: the students' stars for each repaso's material; none yet on e2.
    expect(ratingRepo.summariesByEvent).toHaveBeenCalledWith(['e1', 'e2']);
    expect(result.map((e) => e.materialRating)).toEqual([{ average: 4.5, count: 4 }, { average: null, count: 0 }]);
  });
});

// ─── getEventMetaForPage ─────────────────────────────────────────────────

describe('getEventMetaForPage', () => {
  it('returns null for unknown and Draft slugs', async () => {
    eventRepo.findPublicBySlug.mockResolvedValue(null);
    await expect(service.getEventMetaForPage('nope')).resolves.toBeNull();
    eventRepo.findPublicBySlug.mockResolvedValue(stored({ status: 'Draft' }));
    await expect(service.getEventMetaForPage('repaso-x')).resolves.toBeNull();
  });

  it('returns title, cover and the description truncated to 160 chars', async () => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored({ description: 'x'.repeat(300), status: 'Canceled' }));

    const meta = await service.getEventMetaForPage('repaso-x');

    expect(meta.title).toBe('Repaso X');
    expect(meta.coverImageUrl).toBe('https://cdn.example.com/event-images/x.png');
    expect(meta.description).toHaveLength(160);
    expect(meta.description.endsWith('…')).toBe(true);
    expect(Object.keys(meta).sort()).toEqual(['coverImageUrl', 'description', 'title']);
  });

  it('keeps a short description as is', async () => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored());
    await expect(service.getEventMetaForPage('repaso-x')).resolves.toEqual({
      title: 'Repaso X',
      description: 'Repaso del primer parcial',
      coverImageUrl: 'https://cdn.example.com/event-images/x.png',
    });
  });
});

// ─── Public history and results ─────────────────────────────────────────

describe('listPastEvents', () => {
  const PAST_START = new Date(NOW.getTime() - 48 * HOUR);
  const past = () => stored({ startsAt: PAST_START, endsAt: new Date(PAST_START.getTime() + 2 * HOUR) });

  beforeEach(() => {
    eventRepo.findPastPublic.mockResolvedValue({ events: [past()], total: 13 });
    eventRepo.publicResultsByEvent.mockResolvedValue(
      new Map([['e1', { registered: 35, attended: 33, ratingSum: 153, ratingCount: 33 }]]),
    );
  });

  it('gives each event its attendance and its average rating, without the meeting link or the seats', async () => {
    const { events, total, hasMore } = await service.listPastEvents({ now: NOW });

    expect(events[0].results).toEqual({ registered: 35, attended: 33, ratingCount: 33, ratingAverage: 4.6 });
    expect(events[0].earlyBird).toBeNull();
    expect(JSON.stringify(events)).not.toContain(MEET);
    expect(total).toBe(13);
    expect(hasMore).toBe(true);
  });

  it('hides the average below 3 ratings but keeps the count', async () => {
    eventRepo.publicResultsByEvent.mockResolvedValue(
      new Map([['e1', { registered: 2, attended: 2, ratingSum: 10, ratingCount: 2 }]]),
    );

    const { events } = await service.listPastEvents({ now: NOW });

    expect(events[0].results).toEqual({ registered: 2, attended: 2, ratingCount: 2, ratingAverage: null });
  });

  it('asks for the page it is given', async () => {
    await service.listPastEvents({ page: 3, pageSize: 12, now: NOW });

    expect(eventRepo.findPastPublic).toHaveBeenCalledWith({ now: NOW, take: 12, skip: 24 });
  });
});

describe('getEventResults', () => {
  const PAST_START = new Date(NOW.getTime() - 48 * HOUR);
  const pastStored = (overrides = {}) =>
    stored({ startsAt: PAST_START, endsAt: new Date(PAST_START.getTime() + 2 * HOUR), ...overrides });

  beforeEach(() => {
    eventRepo.findPublicBySlug.mockResolvedValue(pastStored());
    eventRepo.publicResultsByEvent.mockResolvedValue(
      new Map([['e1', { registered: 22, attended: 20, ratingSum: 94, ratingCount: 20 }]]),
    );
    eventRepo.findPublicComments.mockResolvedValue({
      items: [
        {
          id: 'rv1',
          rating: 5,
          comment: '  Muy claro todo  ',
          submittedAt: NOW,
          tutor: { id: 't1', name: 'Tutor Uno' },
          student: { name: 'Ana Pérez', profilePictureUrl: null },
        },
        { id: 'rv2', rating: 4, comment: '   ', submittedAt: NOW, tutor: { id: 't1', name: 'Tutor Uno' }, student: { name: 'Beto' } },
      ],
      total: 2,
    });
  });

  it('returns the figures and the public comments, trimmed, never an empty one', async () => {
    const result = await service.getEventResults({ slug: 'repaso-x', now: NOW });

    expect(result.ended).toBe(true);
    expect(result.results).toEqual({ registered: 22, attended: 20, ratingCount: 20, ratingAverage: 4.7 });
    expect(result.comments).toEqual([
      {
        id: 'rv1',
        rating: 5,
        comment: 'Muy claro todo',
        submittedAt: NOW,
        tutor: { id: 't1', name: 'Tutor Uno' },
        student: { name: 'Ana Pérez', profilePictureUrl: null, verifiedUniversity: null },
      },
    ]);
    expect(result.hasMore).toBe(false);
  });

  it('has nothing to show while the event has not ended', async () => {
    eventRepo.findPublicBySlug.mockResolvedValue(stored());

    const result = await service.getEventResults({ slug: 'repaso-x', now: NOW });

    expect(result).toEqual({ ended: false, results: null, comments: [], totalComments: 0, hasMore: false });
    expect(eventRepo.findPublicComments).not.toHaveBeenCalled();
  });

  it.each(['Draft', 'Canceled'])('answers not found for a %s event', async (status) => {
    eventRepo.findPublicBySlug.mockResolvedValue(pastStored({ status }));

    await expect(service.getEventResults({ slug: 'repaso-x', now: NOW })).rejects.toMatchObject({ code: 'EVENT_NOT_FOUND' });
  });
});
