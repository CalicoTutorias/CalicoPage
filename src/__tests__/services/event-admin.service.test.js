/**
 * @jest-environment node
 *
 * Unit tests for src/lib/services/event-admin.service.js (admin CRUD, publish
 * with Meet, cancel with refunds). Repositories, calendar, email, image and
 * audit are mocked; the event rules, pricing and slug helpers are REAL.
 */

const mockTx = { event: { update: jest.fn() }, eventRegistration: { update: jest.fn() } };

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: { $transaction: jest.fn((fn) => fn(mockTx)) },
}));
jest.mock('@/lib/repositories/event.repository', () => ({
  EVENT_INCLUDE: { tutors: true, course: true },
  create: jest.fn(),
  update: jest.fn(),
  updateIfStatus: jest.fn(),
  findById: jest.fn(),
  findBySlug: jest.fn(),
  findManyAdmin: jest.fn(),
  adminStatsByEvent: jest.fn(),
  countRegistrations: jest.fn(),
  findCourseLevel: jest.fn(),
  deleteById: jest.fn(),
  findApprovedTutors: jest.fn(),
  findUsersByIds: jest.fn(),
  reviewStatsByTutor: jest.fn(),
  findEventReviews: jest.fn(),
  findEventReview: jest.fn(),
  findTutorPayouts: jest.fn(),
  createTutorPayout: jest.fn(),
}));
jest.mock('@/lib/repositories/event-registration.repository', () => ({
  lockEvent: jest.fn(),
  lockRegistration: jest.fn(),
  countEarlyBirdUsage: jest.fn(),
  cancelAllForEvent: jest.fn(),
  findRegistrationsAdmin: jest.fn(),
  findRegistrationAdmin: jest.fn(),
  findPaymentsAdmin: jest.fn(),
  findEventPayment: jest.fn(),
  markPaymentRefunded: jest.fn(),
  surveyAggregates: jest.fn(),
  surveyMarketingAnswers: jest.fn(),
}));
jest.mock('@/lib/services/admin-audit.service', () => ({
  ADMIN_ACTIONS: {
    EVENT_CREATE: 'EVENT_CREATE',
    EVENT_UPDATE: 'EVENT_UPDATE',
    EVENT_PUBLISH: 'EVENT_PUBLISH',
    EVENT_CANCEL: 'EVENT_CANCEL',
    EVENT_DELETE: 'EVENT_DELETE',
    EVENT_PAYMENT_REFUNDED: 'EVENT_PAYMENT_REFUNDED',
    EVENT_TUTOR_PAYOUT: 'EVENT_TUTOR_PAYOUT',
    EVENT_REGISTRATION_APPROVE: 'EVENT_REGISTRATION_APPROVE',
    EVENT_REGISTRATION_REJECT: 'EVENT_REGISTRATION_REJECT',
    EVENT_ATTENDANCE_LINK: 'EVENT_ATTENDANCE_LINK',
    EVENT_REVIEW_DELETE: 'EVENT_REVIEW_DELETE',
  },
  logAction: jest.fn(),
}));
jest.mock('@/lib/repositories/user.repository', () => ({ findById: jest.fn() }));
jest.mock('@/lib/services/admin-metrics.service', () => ({ invalidateAllMetrics: jest.fn() }));
jest.mock('@/lib/services/finance-transfer.service', () => ({ resolveTransfer: jest.fn() }));
jest.mock('@/lib/repositories/review.repository', () => ({
  deleteReview: jest.fn(),
  updateTutorReviewStats: jest.fn(),
}));
jest.mock('@/lib/services/calico-calendar.service', () => ({
  createEventMeeting: jest.fn(),
  updateEventMeeting: jest.fn(),
  cancelEventMeeting: jest.fn(),
}));
jest.mock('@/lib/services/event-email.service', () => ({
  sendEventCanceledTo: jest.fn(),
  sendRegistrationConfirmed: jest.fn(),
  sendEventDetailsTo: jest.fn(),
}));
jest.mock('@/lib/services/email.service', () => ({
  EVENT_EMAIL: { REMINDER: 'EVENT_REMINDER', DETAILS_UPDATED: 'EVENT_DETAILS_UPDATED' },
  isEventEmailConfigured: jest.fn(() => true),
}));
jest.mock('@/lib/repositories/event-survey.repository', () => ({
  findConfirmedRegistrants: jest.fn(),
}));
jest.mock('@/lib/services/event-image.service', () => ({
  generateEventImageUploadUrl: jest.fn(),
  resolveEventImageKey: jest.fn(),
}));

const prisma = require('@/lib/prisma').default;
const eventRepo = require('@/lib/repositories/event.repository');
const regRepo = require('@/lib/repositories/event-registration.repository');
const userRepo = require('@/lib/repositories/user.repository');
const reviewRepo = require('@/lib/repositories/review.repository');
const audit = require('@/lib/services/admin-audit.service');
const finance = require('@/lib/services/finance-transfer.service');
const calendar = require('@/lib/services/calico-calendar.service');
const email = require('@/lib/services/event-email.service');
const surveyRepo = require('@/lib/repositories/event-survey.repository');
const image = require('@/lib/services/event-image.service');
const service = require('@/lib/services/event-admin.service');

const ADMIN = 'admin-1';
const ID = 'evt-1';
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-10-03T15:00:00.000Z');
const START = '2026-10-18T23:00:00.000Z';
const END = '2026-10-19T01:00:00.000Z';
const MEET = 'https://meet.google.com/abc-defg-hij';

function draftInput(overrides = {}) {
  return {
    title: 'Repaso Cálculo',
    description: 'Repaso del primer parcial',
    courseId: null,
    tutorIds: [T2, T1],
    startsAt: START,
    endsAt: END,
    modality: 'Virtual',
    autoMeet: false,
    meetingUrl: 'https://zoom.us/j/123',
    location: null,
    price: 15000,
    earlyBirdSlots: null,
    earlyBirdPercent: null,
    isListed: true,
    ...overrides,
  };
}

function tutorRow(id, position, name) {
  return { eventId: ID, tutorId: id, position, tutor: { id, name, email: `${name}@x.co`, profilePictureUrl: null } };
}

function storedEvent(overrides = {}) {
  return {
    id: ID,
    slug: 'repaso-calculo-ab12',
    title: 'Repaso Cálculo',
    description: 'Repaso del primer parcial',
    coverImageUrl: null,
    courseId: null,
    startsAt: new Date(START),
    endsAt: new Date(END),
    modality: 'Virtual',
    autoMeet: false,
    meetingUrl: 'https://zoom.us/j/123',
    whatsappUrl: null,
    timeTbc: false,
    durationHours: null,
    location: null,
    googleCalendarEventId: null,
    price: '15000.00', // Prisma Decimal
    earlyBirdSlots: null,
    earlyBirdPercent: null,
    isListed: true,
    status: 'Draft',
    publishedAt: null,
    canceledAt: null,
    cancelReason: null,
    lastReminderAt: null,
    createdById: ADMIN,
    createdAt: new Date('2026-10-01T00:00:00.000Z'),
    updatedAt: new Date('2026-10-01T00:00:00.000Z'),
    tutors: [tutorRow(T2, 0, 'Ana'), tutorRow(T1, 1, 'Luis')],
    course: null,
    ...overrides,
  };
}

const p2002 = (meta) => Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta });
const p2003 = (meta) => Object.assign(new Error('Foreign key constraint violated'), { code: 'P2003', meta });

beforeEach(() => {
  jest.clearAllMocks();
  // Best-effort failures are logged on purpose; keep the test output clean.
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  prisma.$transaction.mockImplementation((fn) => fn(mockTx));
  eventRepo.create.mockImplementation(async ({ data }) => storedEvent(data));
  eventRepo.update.mockImplementation(async (id, data) => storedEvent(data));
  eventRepo.updateIfStatus.mockImplementation(async (id, status, data) => storedEvent(data));
  eventRepo.findApprovedTutors.mockImplementation(async (ids) => ids.map((id) => ({ id, name: 'Tutor' })));
  eventRepo.countRegistrations.mockResolvedValue(0);
  eventRepo.findCourseLevel.mockResolvedValue('Foundational');
  eventRepo.adminStatsByEvent.mockResolvedValue(new Map());
  calendar.createEventMeeting.mockResolvedValue({ calendarEventId: 'gcal-1', meetLink: MEET });
  calendar.updateEventMeeting.mockResolvedValue(undefined);
  calendar.cancelEventMeeting.mockResolvedValue(undefined);
  email.sendEventCanceledTo.mockResolvedValue({ messageId: 'm' });
  email.sendEventDetailsTo.mockResolvedValue({ messageId: 'm' });
  surveyRepo.findConfirmedRegistrants.mockResolvedValue([]);
});

// ─── createEvent ──────────────────────────────────────────────────────────

describe('createEvent', () => {
  it('creates a Draft with a numeric price, a slug from the title, the admin as creator and the tutor order', async () => {
    const result = await service.createEvent({ adminId: ADMIN, data: draftInput(), request: null });

    expect(eventRepo.create).toHaveBeenCalledTimes(1);
    const { data, tutorIds } = eventRepo.create.mock.calls[0][0];
    expect(data).toMatchObject({ status: 'Draft', price: 15000, createdById: ADMIN, meetingUrl: 'https://zoom.us/j/123' });
    expect(typeof data.price).toBe('number');
    expect(data.slug).toMatch(/^repaso-calculo-[a-z0-9]{4}$/);
    expect(data).not.toHaveProperty('tutorIds');
    expect(tutorIds).toEqual([T2, T1]);

    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({
      adminId: ADMIN, action: 'EVENT_CREATE', targetType: 'Event', targetId: ID,
    }));
    expect(result).toMatchObject({ id: ID, price: 15000, derivedStatus: 'draft' });
  });

  it('forces meetingUrl to null when autoMeet is on', async () => {
    await service.createEvent({ adminId: ADMIN, data: draftInput({ autoMeet: true, meetingUrl: 'https://zoom.us/j/999' }) });
    expect(eventRepo.create.mock.calls[0][0].data).toMatchObject({ autoMeet: true, meetingUrl: null });
  });

  it('maps empty form strings to null and drops the location of a Virtual event', async () => {
    await service.createEvent({
      adminId: ADMIN,
      data: draftInput({ courseId: '', earlyBirdSlots: '', earlyBirdPercent: '', location: 'Salón 3' }),
    });
    expect(eventRepo.create.mock.calls[0][0].data).toMatchObject({
      courseId: null, earlyBirdSlots: null, earlyBirdPercent: null, location: null,
    });
  });

  it('resolves the cover image key into its public URL', async () => {
    image.resolveEventImageKey.mockResolvedValue('https://cdn.example.com/event-images/a.png');
    await service.createEvent({ adminId: ADMIN, data: draftInput({ coverImageKey: 'event-images/a.png' }) });
    expect(image.resolveEventImageKey).toHaveBeenCalledWith('event-images/a.png');
    expect(eventRepo.create.mock.calls[0][0].data).toMatchObject({ coverImageUrl: 'https://cdn.example.com/event-images/a.png' });
    expect(eventRepo.create.mock.calls[0][0].data).not.toHaveProperty('coverImageKey');
  });

  it('rejects an early-bird that would charge below the minimum', async () => {
    await expect(service.createEvent({
      adminId: ADMIN,
      data: draftInput({ price: 1600, earlyBirdSlots: 1, earlyBirdPercent: 10 }),
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'EARLY_BIRD_BELOW_MINIMUM', field: 'price' });
    expect(eventRepo.create).not.toHaveBeenCalled();
  });

  it('rejects when a tutor is not an approved, active tutor', async () => {
    eventRepo.findApprovedTutors.mockResolvedValue([{ id: T1, name: 'Luis' }]);
    await expect(service.createEvent({ adminId: ADMIN, data: draftInput() }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'TUTOR_NOT_APPROVED', field: 'tutorIds' });
    expect(eventRepo.findApprovedTutors).toHaveBeenCalledWith([T2, T1]);
    expect(eventRepo.create).not.toHaveBeenCalled();
  });

  it('retries a slug collision with a new suffix', async () => {
    const rng = jest.spyOn(Math, 'random');
    [0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5].forEach((v) => rng.mockReturnValueOnce(v));
    eventRepo.create.mockRejectedValueOnce(p2002({ target: ['slug'] }));

    await service.createEvent({ adminId: ADMIN, data: draftInput() });

    expect(eventRepo.create).toHaveBeenCalledTimes(2);
    expect(eventRepo.create.mock.calls[0][0].data.slug).toBe('repaso-calculo-aaaa');
    expect(eventRepo.create.mock.calls[1][0].data.slug).toBe('repaso-calculo-ssss');
    rng.mockRestore();
  });

  it('also recognises the driver-adapter shape of a slug collision', async () => {
    eventRepo.create.mockRejectedValueOnce(p2002({
      modelName: 'Event',
      driverAdapterError: { cause: { kind: 'UniqueConstraintViolation', constraint: { fields: ['slug'] } } },
    }));
    await service.createEvent({ adminId: ADMIN, data: draftInput() });
    expect(eventRepo.create).toHaveBeenCalledTimes(2);
  });

  it('does not retry other unique violations', async () => {
    eventRepo.create.mockRejectedValueOnce(p2002({ target: ['event_id', 'tutor_id'] }));
    await expect(service.createEvent({ adminId: ADMIN, data: draftInput() })).rejects.toMatchObject({ code: 'P2002' });
    expect(eventRepo.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a missing upload', 'NOT_FOUND'],
    ['an invalid image', 'VALIDATION_ERROR'],
  ])('reports %s as a coverImageKey validation error, not a 404', async (_label, code) => {
    image.resolveEventImageKey.mockRejectedValue(Object.assign(new Error('La imagen no se encontró'), { code }));
    await expect(service.createEvent({ adminId: ADMIN, data: draftInput({ coverImageKey: 'event-images/a.png' }) }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'COVER_IMAGE_INVALID', field: 'coverImageKey' });
    expect(eventRepo.create).not.toHaveBeenCalled();
  });

  it('lets an S3 outage while resolving the cover propagate as-is', async () => {
    image.resolveEventImageKey.mockRejectedValue(new Error('S3 down'));
    await expect(service.createEvent({ adminId: ADMIN, data: draftInput({ coverImageKey: 'event-images/a.png' }) }))
      .rejects.toThrow('S3 down');
  });

  it.each([
    ['the driver-adapter shape', { driverAdapterError: { cause: { kind: 'ForeignKeyConstraintViolation', constraint: { index: 'events_course_id_fkey' } } } }],
    ['the classic shape', { field_name: 'events_course_id_fkey (index)' }],
  ])('maps an unknown courseId (P2003, %s) to COURSE_NOT_FOUND', async (_label, meta) => {
    eventRepo.create.mockRejectedValue(p2003(meta));
    await expect(service.createEvent({ adminId: ADMIN, data: draftInput({ courseId: '33333333-3333-4333-8333-333333333333' }) }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'COURSE_NOT_FOUND', field: 'courseId' });
  });

  it('leaves other foreign-key violations alone', async () => {
    eventRepo.create.mockRejectedValue(p2003({
      driverAdapterError: { cause: { kind: 'ForeignKeyConstraintViolation', constraint: { index: 'event_tutors_tutor_id_fkey' } } },
    }));
    await expect(service.createEvent({ adminId: ADMIN, data: draftInput() })).rejects.toMatchObject({ code: 'P2003' });
  });
});

// ─── Level rule (F6) ──────────────────────────────────────────────────────

describe('minimum per tutor of a LEVEL_BASED repaso', () => {
  const COURSE = '33333333-3333-4333-8333-333333333333';
  const created = async (overrides) => {
    await service.createEvent({ adminId: ADMIN, data: draftInput(overrides) });
    return eventRepo.create.mock.calls[0][0].data;
  };

  it.each([['Introductory', 105000], ['Foundational', 135000], ['Challenging', 165000]])(
    'a new 2 h repaso of a %s course stores %i when left empty', async (level, expected) => {
      eventRepo.findCourseLevel.mockResolvedValue(level);
      expect(await created({ courseId: COURSE })).toMatchObject({ earningsRule: 'LEVEL_BASED', tutorMinPayout: expected });
    },
  );

  it('without a course it uses the middle level', async () => {
    expect(await created()).toMatchObject({ tutorMinPayout: 135000 });
    expect(eventRepo.findCourseLevel).not.toHaveBeenCalled();
  });

  it('keeps what the admin typed, and nothing on a free repaso or one whose tutors do not charge', async () => {
    expect(await created({ tutorMinPayout: 80000 })).toMatchObject({ tutorMinPayout: 80000 });
    eventRepo.create.mockClear();
    expect(await created({ price: 0 })).toMatchObject({ tutorMinPayout: null });
    eventRepo.create.mockClear();
    expect(await created({ tutorsUnpaid: true })).toMatchObject({ tutorMinPayout: null });
  });

  it('counts the duration, not the whole day, when the time is to be confirmed', async () => {
    expect(await created({
      timeTbc: true, durationHours: 3, startsAt: '2026-10-18T05:00:00.000Z', endsAt: '2026-10-19T04:59:00.000Z',
    })).toMatchObject({ tutorMinPayout: 202500 });
  });

  it('editing refills an emptied minimum, but never touches a repaso of the previous rule', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ earningsRule: 'LEVEL_BASED', tutorMinPayout: '90000' }));
    await service.updateEvent({ adminId: ADMIN, id: ID, data: { tutorMinPayout: null } });
    expect(eventRepo.update.mock.calls[0][1]).toEqual({ tutorMinPayout: 135000 });

    eventRepo.update.mockClear();
    eventRepo.findById.mockResolvedValue(storedEvent({ earningsRule: 'MIN_OR_SHARE', tutorMinPayout: '90000' }));
    await service.updateEvent({ adminId: ADMIN, id: ID, data: { tutorMinPayout: null } });
    expect(eventRepo.update.mock.calls[0][1]).toEqual({ tutorMinPayout: null });
  });

  it('"Pago a tutores" refills it too', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published', earningsRule: 'LEVEL_BASED', tutorMinPayout: '90000' }));
    await service.updateTutorPay({ adminId: ADMIN, id: ID, data: { tutorMinPayout: null, tutorsUnpaid: false } });
    expect(eventRepo.update.mock.calls[0][1]).toEqual({ tutorMinPayout: 135000 });
  });

  it('says how many students it needs', () => {
    const needs = (over) => service.serializeAdminEvent(storedEvent({ earningsRule: 'LEVEL_BASED', ...over })).minStudents;
    expect(needs({})).toBe(11);
    expect(needs({ price: '0' })).toBeNull();
    expect(needs({ tutorsUnpaid: true })).toBeNull();
    expect(needs({ earningsRule: 'MIN_OR_SHARE' })).toBeNull();
  });
});

// ─── updateEvent ──────────────────────────────────────────────────────────

describe('updateEvent', () => {
  it('rejects NOT_FOUND for an unknown event', async () => {
    eventRepo.findById.mockResolvedValue(null);
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { title: 'Nuevo' } }))
      .rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('locks the price once a registration exists', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published' }));
    eventRepo.countRegistrations.mockResolvedValue(1);

    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { price: 20000 } }))
      .rejects.toMatchObject({ code: 'PRICE_LOCKED' });
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { earlyBirdSlots: 5, earlyBirdPercent: 10 } }))
      .rejects.toMatchObject({ code: 'PRICE_LOCKED' });
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { requiresApproval: true } }))
      .rejects.toMatchObject({ code: 'PRICE_LOCKED' });
    expect(eventRepo.update).not.toHaveBeenCalled();
  });

  it('turns approval on while there are no registrations, but never together with an early-bird', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    eventRepo.countRegistrations.mockResolvedValue(0);
    eventRepo.update.mockImplementation(async (_id, patch) => ({ ...storedEvent(), ...patch }));

    const { event } = await service.updateEvent({ adminId: ADMIN, id: ID, data: { requiresApproval: true } });
    expect(eventRepo.update).toHaveBeenCalledWith(ID, { requiresApproval: true }, undefined);
    expect(event.requiresApproval).toBe(true);

    await expect(service.updateEvent({
      adminId: ADMIN, id: ID, data: { requiresApproval: true, earlyBirdSlots: 5, earlyBirdPercent: 10 },
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'EARLY_BIRD_WITH_APPROVAL' });
  });

  it('changing only the title succeeds and leaves the slug alone, even with registrations', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published' }));
    eventRepo.countRegistrations.mockResolvedValue(3);

    const result = await service.updateEvent({ adminId: ADMIN, id: ID, data: { title: 'Repaso Cálculo II' } });

    expect(eventRepo.update).toHaveBeenCalledTimes(1);
    const [id, patch, tutorIds] = eventRepo.update.mock.calls[0];
    expect(id).toBe(ID);
    expect(patch).toEqual({ title: 'Repaso Cálculo II' });
    expect(tutorIds).toBeUndefined();
    expect(result.event.slug).toBe('repaso-calculo-ab12');
    expect(result.calendarWarning).toBeUndefined();
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'EVENT_UPDATE', targetId: ID }));
  });

  it('accepts the unchanged price from a full form resubmission while registrations exist', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published' }));
    eventRepo.countRegistrations.mockResolvedValue(2);

    await service.updateEvent({ adminId: ADMIN, id: ID, data: draftInput({ location: 'Salón 3', title: 'Otro' }) });

    expect(eventRepo.update.mock.calls[0][1]).toEqual({ title: 'Otro' });
  });

  it('syncs the tutors only when they change', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    await service.updateEvent({ adminId: ADMIN, id: ID, data: { tutorIds: [T1, T2] } });
    expect(eventRepo.findApprovedTutors).toHaveBeenCalledWith([T1, T2]);
    expect(eventRepo.update).toHaveBeenCalledWith(ID, {}, [T1, T2]);
  });

  it('re-validates the merged draft', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { endsAt: '2026-10-18T22:00:00.000Z' } }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'ENDS_BEFORE_START', field: 'endsAt' });
    expect(eventRepo.update).not.toHaveBeenCalled();
  });

  it('patches the Meet event when a Published autoMeet event moves, keeping its link', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({
      status: 'Published', autoMeet: true, meetingUrl: MEET, googleCalendarEventId: 'gcal-1',
    }));
    const newStart = '2026-10-20T23:00:00.000Z';
    const newEnd = '2026-10-21T01:00:00.000Z';

    const result = await service.updateEvent({ adminId: ADMIN, id: ID, data: { startsAt: newStart, endsAt: newEnd } });

    expect(calendar.updateEventMeeting).toHaveBeenCalledWith('gcal-1', expect.objectContaining({
      startsAt: new Date(newStart), endsAt: new Date(newEnd),
    }));
    const patch = eventRepo.update.mock.calls[0][1];
    expect(patch).toEqual({ startsAt: new Date(newStart), endsAt: new Date(newEnd) });
    expect(result.calendarWarning).toBeUndefined();
  });

  it('still saves when the Meet patch fails, flagging calendarWarning', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({
      status: 'Published', autoMeet: true, meetingUrl: MEET, googleCalendarEventId: 'gcal-1',
    }));
    calendar.updateEventMeeting.mockRejectedValue(Object.assign(new Error('boom'), { code: 'CALENDAR_UPDATE_FAILED' }));

    const result = await service.updateEvent({ adminId: ADMIN, id: ID, data: { startsAt: '2026-10-18T22:00:00.000Z' } });

    expect(eventRepo.update).toHaveBeenCalledTimes(1);
    expect(result.calendarWarning).toBe(true);
  });

  it('reports a bad replacement cover as a coverImageKey validation error', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    image.resolveEventImageKey.mockRejectedValue(Object.assign(new Error('nf'), { code: 'NOT_FOUND' }));
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { coverImageKey: 'event-images/b.png' } }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'COVER_IMAGE_INVALID', field: 'coverImageKey' });
    expect(eventRepo.update).not.toHaveBeenCalled();
  });

  it('maps an unknown courseId on update to COURSE_NOT_FOUND', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    eventRepo.update.mockRejectedValue(p2003({
      driverAdapterError: { cause: { kind: 'ForeignKeyConstraintViolation', constraint: { fields: ['course_id'] } } },
    }));
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { courseId: '33333333-3333-4333-8333-333333333333' } }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'COURSE_NOT_FOUND', field: 'courseId' });
  });

  it('rejects INVALID_STATE on a Canceled event', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Canceled' }));
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { title: 'Nuevo' } }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('rejects INVALID_STATE when a Published event changes modality or drops its automatic Meet', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published' }));
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { modality: 'InPerson', location: 'Salón 3' } }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });
    eventRepo.findById.mockResolvedValue(storedEvent({
      status: 'Published', autoMeet: true, meetingUrl: MEET, googleCalendarEventId: 'gcal-1',
    }));
    await expect(service.updateEvent({ adminId: ADMIN, id: ID, data: { autoMeet: false, meetingUrl: 'https://zoom.us/j/1' } }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(eventRepo.update).not.toHaveBeenCalled();
  });

  describe('time to be confirmed and WhatsApp group', () => {
    const DAY_START = '2026-10-19T05:00:00.000Z'; // 00:00 Bogotá
    const DAY_END = '2026-10-20T04:59:00.000Z'; // 23:59 Bogotá
    const tbcEvent = (overrides = {}) => storedEvent({
      status: 'Published', timeTbc: true, durationHours: 2, startsAt: new Date(DAY_START), endsAt: new Date(DAY_END),
      meetingUrl: null, whatsappUrl: 'https://chat.whatsapp.com/abc', ...overrides,
    });
    const confirmedUsers = [
      { id: 'r1', user: { id: 'u1', name: 'Ana', email: 'a@x.co' } },
      { id: 'r2', user: { id: 'u2', name: 'Beto', email: 'b@x.co' } },
    ];

    it('confirming the time with the automatic Meet creates it and emails the confirmed registrants', async () => {
      eventRepo.findById.mockResolvedValue(tbcEvent());
      surveyRepo.findConfirmedRegistrants.mockResolvedValue(confirmedUsers);

      const result = await service.updateEvent({
        adminId: ADMIN,
        id: ID,
        data: { timeTbc: false, durationHours: null, startsAt: START, endsAt: END, autoMeet: true, whatsappUrl: null },
      });

      expect(calendar.createEventMeeting).toHaveBeenCalledWith(expect.objectContaining({
        startsAt: new Date(START), endsAt: new Date(END),
      }));
      const patch = eventRepo.update.mock.calls[0][1];
      expect(patch).toMatchObject({
        timeTbc: false, durationHours: null, autoMeet: true, whatsappUrl: null,
        meetingUrl: MEET, googleCalendarEventId: 'gcal-1',
        startsAt: new Date(START), endsAt: new Date(END),
      });
      expect(email.sendEventDetailsTo).toHaveBeenCalledTimes(2);
      expect(result.notified).toEqual({ sent: 2, failed: 0 });
    });

    it('discards the Meet it created when the update then fails', async () => {
      eventRepo.findById.mockResolvedValue(tbcEvent());
      eventRepo.update.mockRejectedValue(new Error('db down'));

      await expect(service.updateEvent({
        adminId: ADMIN,
        id: ID,
        data: { timeTbc: false, durationHours: null, startsAt: START, endsAt: END, autoMeet: true, whatsappUrl: null },
      })).rejects.toThrow('db down');
      expect(calendar.cancelEventMeeting).toHaveBeenCalledWith('gcal-1');
      expect(email.sendEventDetailsTo).not.toHaveBeenCalled();
    });

    it('does not create a Meet while the time is still to be confirmed', async () => {
      eventRepo.findById.mockResolvedValue(tbcEvent({ whatsappUrl: null, autoMeet: true }));
      await service.updateEvent({ adminId: ADMIN, id: ID, data: { title: 'Otro título' } });
      expect(calendar.createEventMeeting).not.toHaveBeenCalled();
      expect(email.sendEventDetailsTo).not.toHaveBeenCalled();
    });

    it('emails the confirmed registrants when the WhatsApp group link is set on a published event', async () => {
      eventRepo.findById.mockResolvedValue(tbcEvent({ whatsappUrl: null, meetingUrl: 'https://zoom.us/j/1' }));
      surveyRepo.findConfirmedRegistrants.mockResolvedValue(confirmedUsers);

      const result = await service.updateEvent({
        adminId: ADMIN, id: ID, data: { whatsappUrl: 'https://chat.whatsapp.com/xyz', meetingUrl: null },
      });

      expect(email.sendEventDetailsTo).toHaveBeenCalledTimes(2);
      expect(result.notified.sent).toBe(2);
    });

    it('counts failed emails without failing the update', async () => {
      eventRepo.findById.mockResolvedValue(tbcEvent());
      surveyRepo.findConfirmedRegistrants.mockResolvedValue(confirmedUsers);
      email.sendEventDetailsTo.mockRejectedValueOnce(new Error('brevo'));

      const result = await service.updateEvent({
        adminId: ADMIN, id: ID, data: { whatsappUrl: 'https://chat.whatsapp.com/other' },
      });
      expect(result.notified).toEqual({ sent: 1, failed: 1 });
    });

    it('does not email anyone for an unrelated edit', async () => {
      eventRepo.findById.mockResolvedValue(tbcEvent());
      const result = await service.updateEvent({ adminId: ADMIN, id: ID, data: { title: 'Otro título' } });
      expect(email.sendEventDetailsTo).not.toHaveBeenCalled();
      expect(result.notified).toBeUndefined();
    });

    it('does not let an event with a generated Meet go back to time to be confirmed', async () => {
      eventRepo.findById.mockResolvedValue(storedEvent({
        status: 'Published', autoMeet: true, meetingUrl: MEET, googleCalendarEventId: 'gcal-1',
      }));
      await expect(service.updateEvent({
        adminId: ADMIN, id: ID, data: { timeTbc: true, durationHours: 2, startsAt: DAY_START, endsAt: DAY_END },
      })).rejects.toMatchObject({ code: 'INVALID_STATE', field: 'timeTbc' });
    });

    it('requires a duration while the time is to be confirmed', async () => {
      eventRepo.findById.mockResolvedValue(storedEvent());
      await expect(service.updateEvent({
        adminId: ADMIN, id: ID, data: { timeTbc: true, durationHours: null, startsAt: DAY_START, endsAt: DAY_END },
      })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'DURATION_INVALID', field: 'durationHours' });
    });
  });
});

// ─── publishEvent ─────────────────────────────────────────────────────────

describe('publishEvent', () => {
  it('creates the Meet and publishes a Draft autoMeet event', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ autoMeet: true, meetingUrl: null }));

    const result = await service.publishEvent({ adminId: ADMIN, id: ID, request: null, now: NOW });

    expect(calendar.createEventMeeting).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Repaso Cálculo', startsAt: new Date(START), endsAt: new Date(END),
    }));
    expect(eventRepo.updateIfStatus).toHaveBeenCalledWith(ID, 'Draft', {
      status: 'Published', publishedAt: NOW, meetingUrl: MEET, googleCalendarEventId: 'gcal-1',
    });
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'EVENT_PUBLISH', targetId: ID }));
    expect(result).toMatchObject({ status: 'Published', derivedStatus: 'published', meetingUrl: MEET });
  });

  it('publishes an autoMeet event with the time to be confirmed without creating the Meet yet', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({
      autoMeet: true, meetingUrl: null, timeTbc: true, durationHours: 2,
      startsAt: new Date('2026-10-19T05:00:00.000Z'), endsAt: new Date('2026-10-20T04:59:00.000Z'),
    }));
    await service.publishEvent({ adminId: ADMIN, id: ID, now: NOW });
    expect(calendar.createEventMeeting).not.toHaveBeenCalled();
    expect(eventRepo.updateIfStatus).toHaveBeenCalledWith(ID, 'Draft', { status: 'Published', publishedAt: NOW });
  });

  it('publishes a WhatsApp-group event without a Meet or a pasted link', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ meetingUrl: null, whatsappUrl: 'https://chat.whatsapp.com/abc' }));
    await service.publishEvent({ adminId: ADMIN, id: ID, now: NOW });
    expect(calendar.createEventMeeting).not.toHaveBeenCalled();
    expect(eventRepo.updateIfStatus).toHaveBeenCalledWith(ID, 'Draft', { status: 'Published', publishedAt: NOW });
  });

  it('publishes a pasted-link event without touching the calendar', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    await service.publishEvent({ adminId: ADMIN, id: ID, now: NOW });
    expect(calendar.createEventMeeting).not.toHaveBeenCalled();
    expect(eventRepo.updateIfStatus).toHaveBeenCalledWith(ID, 'Draft', { status: 'Published', publishedAt: NOW });
  });

  it('cancels a Meet-less calendar event and fails with CALENDAR_ERROR, staying Draft', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ autoMeet: true, meetingUrl: null }));
    calendar.createEventMeeting.mockResolvedValue({ calendarEventId: 'gcal-2', meetLink: null });

    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW }))
      .rejects.toMatchObject({ code: 'CALENDAR_ERROR' });
    expect(calendar.cancelEventMeeting).toHaveBeenCalledWith('gcal-2');
    expect(eventRepo.updateIfStatus).not.toHaveBeenCalled();
  });

  it('still fails with CALENDAR_ERROR when that best-effort cleanup also fails', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ autoMeet: true, meetingUrl: null }));
    calendar.createEventMeeting.mockResolvedValue({ calendarEventId: 'gcal-2', meetLink: null });
    calendar.cancelEventMeeting.mockRejectedValue(new Error('down'));

    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW }))
      .rejects.toMatchObject({ code: 'CALENDAR_ERROR' });
  });

  it('cancels the new Meet and rethrows when the publish write fails', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ autoMeet: true, meetingUrl: null }));
    eventRepo.updateIfStatus.mockRejectedValue(new Error('db down'));

    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW })).rejects.toThrow('db down');
    expect(calendar.cancelEventMeeting).toHaveBeenCalledWith('gcal-1');
    expect(audit.logAction).not.toHaveBeenCalled();
  });

  it('loses a concurrent publish with INVALID_STATE and cancels its own Meet', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ autoMeet: true, meetingUrl: null }));
    eventRepo.updateIfStatus.mockResolvedValue(null); // another request already published it

    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(eventRepo.updateIfStatus).toHaveBeenCalledWith(ID, 'Draft', expect.objectContaining({ googleCalendarEventId: 'gcal-1' }));
    expect(calendar.cancelEventMeeting).toHaveBeenCalledWith('gcal-1');
    expect(audit.logAction).not.toHaveBeenCalled();
  });

  it('loses a concurrent publish of a pasted-link event without touching the calendar', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    eventRepo.updateIfStatus.mockResolvedValue(null);

    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(calendar.cancelEventMeeting).not.toHaveBeenCalled();
  });

  it('maps CALENDAR_NOT_CONFIGURED to CALENDAR_ERROR', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ autoMeet: true, meetingUrl: null }));
    calendar.createEventMeeting.mockRejectedValue(Object.assign(new Error('nc'), { code: 'CALENDAR_NOT_CONFIGURED' }));

    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW }))
      .rejects.toMatchObject({ code: 'CALENDAR_ERROR' });
    expect(eventRepo.updateIfStatus).not.toHaveBeenCalled();
  });

  it('rejects INVALID_STATE for a non-Draft and STARTS_IN_PAST for a past start', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published' }));
    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });

    eventRepo.findById.mockResolvedValue(storedEvent({
      startsAt: new Date('2026-10-01T23:00:00.000Z'), endsAt: new Date('2026-10-02T01:00:00.000Z'),
    }));
    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'STARTS_IN_PAST' });
    expect(calendar.createEventMeeting).not.toHaveBeenCalled();
    expect(eventRepo.updateIfStatus).not.toHaveBeenCalled();
  });

  it('rejects when a tutor is no longer approved', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    eventRepo.findApprovedTutors.mockResolvedValue([{ id: T1, name: 'Luis' }]);
    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: NOW }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'TUTOR_NOT_APPROVED' });
    expect(eventRepo.updateIfStatus).not.toHaveBeenCalled();
  });
});

// ─── cancelEvent ──────────────────────────────────────────────────────────

describe('cancelEvent', () => {
  const published = () => storedEvent({
    status: 'Published', autoMeet: true, meetingUrl: MEET, googleCalendarEventId: 'gcal-1',
  });
  const canceledRow = () => ({ ...published(), status: 'Canceled', canceledAt: NOW, cancelReason: 'Tutor enfermo' });

  beforeEach(() => {
    eventRepo.findById.mockResolvedValue(published());
    regRepo.lockEvent.mockResolvedValue({ id: ID, status: 'Published' });
    regRepo.cancelAllForEvent.mockResolvedValue({
      confirmed: [
        { id: 'r1', userId: 'u1', finalAmount: '13500.00' },
        { id: 'r2', userId: 'u2', finalAmount: '15000.00' },
      ],
    });
    mockTx.event.update.mockResolvedValue(canceledRow());
    eventRepo.findUsersByIds.mockResolvedValue([
      { id: 'u1', name: 'Uno', email: 'uno@x.co' },
      { id: 'u2', name: 'Dos', email: 'dos@x.co' },
    ]);
  });

  it('cancels everything in one locked transaction, then emails, frees the Meet and audits', async () => {
    prisma.$transaction.mockImplementationOnce(async (fn) => {
      const out = await fn(mockTx);
      // Side effects happen only after the transaction commits.
      expect(email.sendEventCanceledTo).not.toHaveBeenCalled();
      expect(calendar.cancelEventMeeting).not.toHaveBeenCalled();
      return out;
    });

    const result = await service.cancelEvent({ adminId: ADMIN, id: ID, reason: '  Tutor enfermo ', request: null, now: NOW });

    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { maxWait: 10_000, timeout: 15_000 });
    expect(regRepo.lockEvent).toHaveBeenCalledWith(mockTx, ID);
    expect(regRepo.cancelAllForEvent).toHaveBeenCalledWith(mockTx, ID, NOW);
    expect(regRepo.lockEvent.mock.invocationCallOrder[0])
      .toBeLessThan(regRepo.cancelAllForEvent.mock.invocationCallOrder[0]);
    expect(mockTx.event.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: ID },
      data: { status: 'Canceled', canceledAt: NOW, cancelReason: 'Tutor enfermo' },
    }));

    expect(eventRepo.findUsersByIds).toHaveBeenCalledWith(['u1', 'u2']);
    expect(email.sendEventCanceledTo).toHaveBeenCalledTimes(2);
    expect(email.sendEventCanceledTo).toHaveBeenCalledWith({
      event: expect.objectContaining({ status: 'Canceled', cancelReason: 'Tutor enfermo' }),
      user: expect.objectContaining({ id: 'u1', email: 'uno@x.co' }),
      amountPaid: 13500,
    });
    expect(email.sendEventCanceledTo).toHaveBeenCalledWith(expect.objectContaining({
      user: expect.objectContaining({ id: 'u2' }), amountPaid: 15000,
    }));
    expect(calendar.cancelEventMeeting).toHaveBeenCalledWith('gcal-1');
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'EVENT_CANCEL', targetId: ID }));
    expect(result).toMatchObject({ status: 'Canceled', derivedStatus: 'canceled' });
  });

  it('stores a null reason when none is given', async () => {
    await service.cancelEvent({ adminId: ADMIN, id: ID, now: NOW });
    expect(mockTx.event.update.mock.calls[0][0].data.cancelReason).toBeNull();
  });

  it('does not fail when an email, the user lookup or the calendar fails', async () => {
    email.sendEventCanceledTo.mockRejectedValueOnce(new Error('brevo down'));
    calendar.cancelEventMeeting.mockRejectedValue(new Error('calendar down'));
    await expect(service.cancelEvent({ adminId: ADMIN, id: ID, now: NOW })).resolves.toMatchObject({ status: 'Canceled' });
    expect(email.sendEventCanceledTo).toHaveBeenCalledTimes(2);

    eventRepo.findUsersByIds.mockRejectedValue(new Error('db blip'));
    await expect(service.cancelEvent({ adminId: ADMIN, id: ID, now: NOW })).resolves.toMatchObject({ status: 'Canceled' });
    expect(audit.logAction).toHaveBeenCalledTimes(2);
  });

  it('skips the calendar when the event has no Meet', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published' }));
    mockTx.event.update.mockResolvedValue(storedEvent({ status: 'Canceled', canceledAt: NOW }));
    await service.cancelEvent({ adminId: ADMIN, id: ID, now: NOW });
    expect(calendar.cancelEventMeeting).not.toHaveBeenCalled();
  });

  it('rejects INVALID_STATE for a Draft or a Canceled event', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Draft' }));
    await expect(service.cancelEvent({ adminId: ADMIN, id: ID, now: NOW })).rejects.toMatchObject({ code: 'INVALID_STATE' });

    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Canceled' }));
    await expect(service.cancelEvent({ adminId: ADMIN, id: ID, now: NOW })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects INVALID_STATE when a concurrent cancel won the lock', async () => {
    regRepo.lockEvent.mockResolvedValue({ id: ID, status: 'Canceled' });
    await expect(service.cancelEvent({ adminId: ADMIN, id: ID, now: NOW })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(regRepo.cancelAllForEvent).not.toHaveBeenCalled();
    expect(email.sendEventCanceledTo).not.toHaveBeenCalled();
  });
});

// ─── deleteDraftEvent ─────────────────────────────────────────────────────

describe('deleteDraftEvent', () => {
  it('refuses to delete a Published event', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published' }));
    await expect(service.deleteDraftEvent({ adminId: ADMIN, id: ID })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(eventRepo.deleteById).not.toHaveBeenCalled();
  });

  it('deletes a Draft and audits it', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    await service.deleteDraftEvent({ adminId: ADMIN, id: ID, request: null });
    expect(eventRepo.deleteById).toHaveBeenCalledWith(ID);
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'EVENT_DELETE', targetId: ID }));
  });
});

// ─── reads ────────────────────────────────────────────────────────────────

describe('reads and serialization', () => {
  it('serializeAdminEvent exposes a numeric price, flat tutors, stats and the derived status', () => {
    const stats = { confirmed: 4, pending: 1, canceled: 0, responses: 2 };
    const out = service.serializeAdminEvent(storedEvent({ status: 'Published' }), stats, NOW);
    expect(out).toMatchObject({
      id: ID, slug: 'repaso-calculo-ab12', price: 15000, status: 'Published', derivedStatus: 'published', stats, course: null,
    });
    expect(out.tutors).toEqual([
      { id: T2, name: 'Ana', email: 'Ana@x.co', profilePictureUrl: null },
      { id: T1, name: 'Luis', email: 'Luis@x.co', profilePictureUrl: null },
    ]);

    const later = new Date('2026-10-20T00:00:00.000Z');
    expect(service.serializeAdminEvent(storedEvent({ status: 'Published' }), stats, later).derivedStatus).toBe('finished');
    expect(service.serializeAdminEvent(storedEvent({ status: 'Canceled' }), stats, later).derivedStatus).toBe('canceled');
  });

  it('listEventsAdmin forwards the filter and attaches per-event stats', async () => {
    eventRepo.findManyAdmin.mockResolvedValue([storedEvent()]);
    eventRepo.adminStatsByEvent.mockResolvedValue(new Map([[ID, { confirmed: 2, pending: 0, canceled: 1, responses: 1 }]]));

    const events = await service.listEventsAdmin({ filter: 'draft', now: NOW });

    expect(eventRepo.findManyAdmin).toHaveBeenCalledWith({ filter: 'draft', now: NOW });
    expect(eventRepo.adminStatsByEvent).toHaveBeenCalledWith([ID]);
    expect(events[0].stats).toEqual({ confirmed: 2, pending: 0, canceled: 1, responses: 1 });
  });

  it('getEventAdmin 404s on an unknown id', async () => {
    eventRepo.findById.mockResolvedValue(null);
    await expect(service.getEventAdmin(ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

// ─── registrations, payments, survey, payouts ─────────────────────────────

describe('registrations admin', () => {
  const regRow = (o = {}) => ({
    id: 'r1',
    status: 'Confirmed',
    earlyBird: true,
    finalAmount: '12000.00',
    source: 'instagram',
    createdAt: new Date('2026-10-04T10:00:00.000Z'),
    confirmedAt: new Date('2026-10-04T10:05:00.000Z'),
    canceledAt: null,
    refundMethod: null,
    refundMethodDetails: null,
    user: { name: 'Ana', email: 'ana@x.co', phoneNumber: '300', marketingOptInAt: new Date(), career: { name: 'Ingeniería' } },
    surveyResponses: [{ sessionIndex: 0, attended: true, heardFrom: 'calico', heardFromDetail: null, wouldRecommend: 'yes' }],
    ...o,
  });

  it('flattens rows', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    regRepo.findRegistrationsAdmin.mockResolvedValue([regRow(), regRow({ id: 'r2', surveyResponses: [], user: { name: 'Bo', email: 'b@x.co', phoneNumber: null, marketingOptInAt: null, career: null } })]);
    const rows = await service.listRegistrationsAdmin(ID);
    expect(rows[0]).toEqual({
      id: 'r1', name: 'Ana', email: 'ana@x.co', phone: '300', career: 'Ingeniería', status: 'Confirmed', earlyBird: true,
      finalAmount: 12000, source: 'instagram', surveyAnswered: true, attended: true, marketingOptIn: true,
      registeredAt: new Date('2026-10-04T10:00:00.000Z'), confirmedAt: new Date('2026-10-04T10:05:00.000Z'), canceledAt: null,
      refundMethod: null, refundMethodDetails: null, reviewedAt: null,
      heardFrom: 'calico', heardFromDetail: null, wouldRecommend: 'yes',
    });
    expect(rows[1]).toMatchObject({ career: null, phone: null, surveyAnswered: false, attended: null, marketingOptIn: false });
  });

  it('a multi-day repaso: answered with any day, attended with any day, no marketing answers', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    const day = (sessionIndex, attended) => ({ sessionIndex, attended, heardFrom: null, heardFromDetail: null, wouldRecommend: null });
    regRepo.findRegistrationsAdmin.mockResolvedValue([
      regRow({ surveyResponses: [day(0, false), day(1, true)] }),
      regRow({ id: 'r2', surveyResponses: [day(0, false)] }),
    ]);
    const rows = await service.listRegistrationsAdmin(ID);
    expect(rows[0]).toMatchObject({ surveyAnswered: true, attended: true, heardFrom: null, wouldRecommend: null });
    expect(rows[1]).toMatchObject({ surveyAnswered: true, attended: false });
  });

  it('404s an unknown event', async () => {
    eventRepo.findById.mockResolvedValue(null);
    await expect(service.listRegistrationsAdmin(ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('builds a Spanish CSV with BOM and CRLF: Sí/No booleans, Bogotá local times, formulas neutralised', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    regRepo.findRegistrationsAdmin.mockResolvedValue([
      regRow({ source: '=cmd()' }),
      regRow({
        id: 'r2',
        status: 'Canceled',
        earlyBird: false,
        source: null,
        createdAt: new Date('2026-10-04T03:30:00.000Z'), // 22:30 the day before in Bogotá
        confirmedAt: null,
        canceledAt: new Date('2026-10-05T17:45:00.000Z'),
        surveyResponses: [],
        user: { name: 'Bo', email: 'b@x.co', phoneNumber: null, marketingOptInAt: null, career: null },
      }),
    ]);
    const csv = service.registrationsCsv(await service.listRegistrationsAdmin(ID));
    expect(csv.startsWith('﻿')).toBe(true);
    const [header, line, line2] = csv.slice(1).split('\r\n');
    expect(header).toBe('Nombre,Correo,Celular,Carrera,Estado,Descuento,Monto,Origen,Respondió encuesta,Asistió,Cómo se enteró,Cómo se enteró (detalle),Lo recomendaría,Acepta marketing,Inscrito el,Confirmado el,Revisado el,Cancelado el,Método reembolso,Datos reembolso');
    expect(line).toBe("Ana,ana@x.co,300,Ingeniería,Confirmed,Sí,12000,'=cmd(),Sí,Sí,Anuncios de Calico,,Sí,Sí,2026-10-04 05:00,2026-10-04 05:05,,,,");
    expect(line2).toBe('Bo,b@x.co,,,Canceled,No,12000,,No,,,,,No,2026-10-03 22:30,,,2026-10-05 12:45,,');
  });
});

describe('reviewRegistration (approval events)', () => {
  const RID = 'reg-1';
  const event = (o = {}) => storedEvent({ status: 'Published', requiresApproval: true, ...o });
  const lockedRow = (o = {}) => ({ id: ID, status: 'Published', requires_approval: true, ...o });
  const regRow = (o = {}) => ({ id: RID, eventId: ID, userId: 'u1', status: 'PendingApproval', finalAmount: '15000.00', ...o });
  const adminRow = { id: RID, user: { name: 'Ana', email: 'ana@x.co', phoneNumber: null, marketingOptInAt: null, career: null }, surveyResponses: [] };
  const BEFORE = new Date('2026-10-10T15:00:00.000Z');

  beforeEach(() => {
    eventRepo.findById.mockResolvedValue(event());
    regRepo.lockEvent.mockResolvedValue(lockedRow());
    regRepo.lockRegistration.mockResolvedValue(regRow());
    mockTx.eventRegistration.update.mockImplementation(async ({ data }) => regRow(data));
    regRepo.findRegistrationAdmin.mockResolvedValue({ ...regRow({ status: 'Confirmed' }), ...adminRow });
    userRepo.findById.mockResolvedValue({ id: 'u1', name: 'Ana', email: 'ana@x.co' });
    email.sendRegistrationConfirmed.mockResolvedValue({ ok: true });
  });

  it('approves under the event lock, emails the confirmation after the commit and audits', async () => {
    prisma.$transaction.mockImplementationOnce(async (fn, opts) => {
      const out = await fn(mockTx, opts);
      expect(email.sendRegistrationConfirmed).not.toHaveBeenCalled();
      return out;
    });

    const result = await service.reviewRegistration({ adminId: ADMIN, eventId: ID, registrationId: RID, decision: 'approve', request: null, now: BEFORE });

    expect(regRepo.lockEvent).toHaveBeenCalledWith(mockTx, ID);
    expect(regRepo.lockRegistration).toHaveBeenCalledWith(mockTx, RID);
    expect(regRepo.lockEvent.mock.invocationCallOrder[0]).toBeLessThan(regRepo.lockRegistration.mock.invocationCallOrder[0]);
    expect(mockTx.eventRegistration.update).toHaveBeenCalledWith({
      where: { id: RID },
      data: { status: 'Confirmed', reviewedAt: BEFORE, reviewedById: ADMIN, confirmedAt: BEFORE },
    });
    expect(email.sendRegistrationConfirmed).toHaveBeenCalledWith(expect.objectContaining({
      event: expect.objectContaining({ id: ID }),
      registration: expect.objectContaining({ id: RID, status: 'Confirmed' }),
      user: { id: 'u1', name: 'Ana', email: 'ana@x.co' },
    }));
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({
      adminId: ADMIN,
      action: 'EVENT_REGISTRATION_APPROVE',
      targetType: 'EventRegistration',
      targetId: RID,
      payload: expect.objectContaining({ from: 'PendingApproval', to: 'Confirmed', userId: 'u1', emailSent: true }),
    }));
    expect(result).toMatchObject({ emailSent: true, registration: { id: RID, status: 'Confirmed', name: 'Ana' } });
  });

  describe('early-bird seats on approval', () => {
    const EARLY = { price: '40000.00', early_bird_slots: 5, early_bird_percent: 10 };
    const approve = () => service.reviewRegistration({ adminId: ADMIN, eventId: ID, registrationId: RID, decision: 'approve', now: BEFORE });

    it('grants the discount while seats remain, so the counter goes down', async () => {
      regRepo.lockEvent.mockResolvedValue(lockedRow(EARLY));
      regRepo.countEarlyBirdUsage.mockResolvedValue(4);

      await approve();

      expect(regRepo.countEarlyBirdUsage).toHaveBeenCalledWith(mockTx, expect.objectContaining({ eventId: ID, excludeUserId: 'u1' }));
      expect(mockTx.eventRegistration.update).toHaveBeenCalledWith({
        where: { id: RID },
        data: expect.objectContaining({ earlyBird: true, listPrice: 40000, discountAmount: 4000, finalAmount: 36000 }),
      });
    });

    it('does not grant it once every seat is taken', async () => {
      regRepo.lockEvent.mockResolvedValue(lockedRow(EARLY));
      regRepo.countEarlyBirdUsage.mockResolvedValue(5);

      await approve();

      expect(mockTx.eventRegistration.update).toHaveBeenCalledWith({
        where: { id: RID },
        data: expect.objectContaining({ earlyBird: false, discountAmount: 0, finalAmount: 40000 }),
      });
    });
  });

  it('rejects a pending or an approved registration without email; an approval after the end sends none either', async () => {
    await service.reviewRegistration({ adminId: ADMIN, eventId: ID, registrationId: RID, decision: 'reject', now: BEFORE });
    expect(mockTx.eventRegistration.update).toHaveBeenLastCalledWith({
      where: { id: RID }, data: { status: 'Rejected', reviewedAt: BEFORE, reviewedById: ADMIN },
    });

    regRepo.lockRegistration.mockResolvedValue(regRow({ status: 'Confirmed' }));
    await service.reviewRegistration({ adminId: ADMIN, eventId: ID, registrationId: RID, decision: 'reject', now: BEFORE });

    regRepo.lockRegistration.mockResolvedValue(regRow({ status: 'Rejected' }));
    const late = await service.reviewRegistration({ adminId: ADMIN, eventId: ID, registrationId: RID, decision: 'approve', now: new Date(END) });
    expect(late.emailSent).toBe(false);
    expect(email.sendRegistrationConfirmed).not.toHaveBeenCalled();
  });

  it('a failed email never fails the approval', async () => {
    email.sendRegistrationConfirmed.mockRejectedValue(new Error('Brevo down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    const result = await service.reviewRegistration({ adminId: ADMIN, eventId: ID, registrationId: RID, decision: 'approve', now: BEFORE });

    expect(result.emailSent).toBe(false);
    console.error.mockRestore();
  });

  it.each([
    ['an event without approval', () => regRepo.lockEvent.mockResolvedValue(lockedRow({ requires_approval: false })), 'INVALID_STATE'],
    ['a canceled event', () => regRepo.lockEvent.mockResolvedValue(lockedRow({ status: 'Canceled' })), 'INVALID_STATE'],
    ['a registration of another event', () => regRepo.lockRegistration.mockResolvedValue(regRow({ eventId: 'other' })), 'NOT_FOUND'],
    ['a missing registration', () => regRepo.lockRegistration.mockResolvedValue(null), 'NOT_FOUND'],
    ['approving an already Confirmed row', () => regRepo.lockRegistration.mockResolvedValue(regRow({ status: 'Confirmed' })), 'INVALID_STATE'],
    ['approving a user-canceled row', () => regRepo.lockRegistration.mockResolvedValue(regRow({ status: 'Canceled' })), 'INVALID_STATE'],
  ])('refuses %s', async (_label, arrange, code) => {
    arrange();
    await expect(service.reviewRegistration({ adminId: ADMIN, eventId: ID, registrationId: RID, decision: 'approve', now: BEFORE }))
      .rejects.toMatchObject({ code });
    expect(mockTx.eventRegistration.update).not.toHaveBeenCalled();
    expect(audit.logAction).not.toHaveBeenCalled();
  });

  it('refuses an unknown decision before touching anything', async () => {
    await expect(service.reviewRegistration({ adminId: ADMIN, eventId: ID, registrationId: RID, decision: 'maybe' }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'INVALID_DECISION' });
    expect(eventRepo.findById).not.toHaveBeenCalled();
  });
});

describe('payments admin', () => {
  const pay = (o = {}) => ({
    id: 'p1', wompiId: 'w1', reference: 'ref', amount: '10000.00', originalAmount: '12000.00', discountAmount: '2000.00',
    flag: null, refundStatus: 'None', refundedAt: null, createdAt: new Date('2026-10-04T10:00:00.000Z'),
    registration: { refundMethod: 'Nequi', refundMethodDetails: '300', user: { name: 'Ana', email: 'ana@x.co' } },
    ...o,
  });

  it('serializes payments and computes totals through eventPaymentTotals', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    regRepo.findPaymentsAdmin.mockResolvedValue([pay(), pay({ id: 'p2', refundStatus: 'Pending', amount: '5000.00' })]);
    eventRepo.findTutorPayouts.mockResolvedValue([{ amount: '3000.00' }]);
    const out = await service.getEventPaymentsAdmin(ID);
    expect(out.payments[0]).toEqual({
      id: 'p1', wompiId: 'w1', reference: 'ref', amount: 10000, originalAmount: 12000, discountAmount: 2000, flag: null,
      refundStatus: 'None', refundAmount: null, refundedAt: null, createdAt: new Date('2026-10-04T10:00:00.000Z'),
      user: { name: 'Ana', email: 'ana@x.co' }, refundMethod: 'Nequi', refundMethodDetails: '300',
    });
    expect(out.totals).toMatchObject({ gross: 10000, refundsPending: 5000, tutorPayouts: 3000 });
  });
});

describe('markPaymentRefunded', () => {
  const NOW2 = new Date('2026-10-10T00:00:00.000Z');
  const row = (refundStatus) => ({ id: 'p1', amount: '10000.00', refundStatus, registration: { user: {} } });

  const TRANSFER = { accountId: 'acc-bank', paidAt: NOW2, proofS3Key: 'finance-proofs/2026-10/x.png' };
  beforeEach(() => finance.resolveTransfer.mockResolvedValue(TRANSFER));

  it('moves Pending to Refunded with its transfer and audits', async () => {
    regRepo.findEventPayment.mockResolvedValueOnce(row('Pending')).mockResolvedValueOnce(row('Refunded'));
    regRepo.markPaymentRefunded.mockResolvedValue(1);
    const out = await service.markPaymentRefunded({
      adminId: ADMIN, eventId: ID, paymentId: 'p1', accountId: 'acc-bank', proofS3Key: TRANSFER.proofS3Key, request: null,
    });
    expect(regRepo.markPaymentRefunded).toHaveBeenCalledWith('p1', {
      refundedById: ADMIN, now: NOW2, refundAmount: null, refundAccountId: 'acc-bank', refundProofS3Key: TRANSFER.proofS3Key,
    });
    expect(out.refundStatus).toBe('Refunded');
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({
      action: 'EVENT_PAYMENT_REFUNDED',
      targetId: 'p1',
      payload: { paymentId: 'p1', eventId: ID, amount: 10000, refundAmount: 10000, accountId: 'acc-bank' },
    }));
  });

  it('records a partial refund and refuses one above the charge', async () => {
    regRepo.findEventPayment.mockResolvedValue(row('Pending'));
    regRepo.markPaymentRefunded.mockResolvedValue(1);
    await service.markPaymentRefunded({ adminId: ADMIN, eventId: ID, paymentId: 'p1', amount: 4000 });
    expect(regRepo.markPaymentRefunded).toHaveBeenCalledWith('p1', expect.objectContaining({ refundAmount: 4000 }));
    await expect(service.markPaymentRefunded({ adminId: ADMIN, eventId: ID, paymentId: 'p1', amount: 20000 }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', field: 'amount' });
  });

  it('404s a payment of another event', async () => {
    regRepo.findEventPayment.mockResolvedValue(null);
    await expect(service.markPaymentRefunded({ adminId: ADMIN, eventId: ID, paymentId: 'p9' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(regRepo.markPaymentRefunded).not.toHaveBeenCalled();
  });

  it.each(['None', 'Refunded'])('409s a %s payment', async (refundStatus) => {
    regRepo.findEventPayment.mockResolvedValue(row(refundStatus));
    await expect(service.markPaymentRefunded({ adminId: ADMIN, eventId: ID, paymentId: 'p1' })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(audit.logAction).not.toHaveBeenCalled();
  });

  it('409s when another admin got there first', async () => {
    regRepo.findEventPayment.mockResolvedValue(row('Pending'));
    regRepo.markPaymentRefunded.mockResolvedValue(0);
    await expect(service.markPaymentRefunded({ adminId: ADMIN, eventId: ID, paymentId: 'p1' })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(audit.logAction).not.toHaveBeenCalled();
  });
});

describe('getSurveyResultsAdmin', () => {
  const NO_MARKETING = { heardFrom: [], recommend: [], otherDetails: [] };
  beforeEach(() => {
    eventRepo.findById.mockResolvedValue(storedEvent());
    regRepo.surveyMarketingAnswers.mockResolvedValue(NO_MARKETING);
  });

  it('computes rounded rates and averages and lists every review, with or without a comment', async () => {
    regRepo.surveyAggregates.mockResolvedValue({ confirmedCount: 3, responseCount: 2, attendedCount: 1, eventAverage: 4.666 });
    eventRepo.reviewStatsByTutor.mockResolvedValue([{ tutorId: T1, _avg: { rating: 4.5 }, _count: { id: 2 } }]);
    eventRepo.findEventReviews.mockResolvedValue([
      { id: 'rv1', rating: 5, comment: 'Genial', tutor: { name: 'Ana' }, student: { name: 'Sofía' } },
      { id: 'rv2', rating: 3, comment: '   ', tutor: { name: 'Luis' }, student: { name: 'Sofía' } },
      { id: 'rv3', rating: 4, comment: null, tutor: { name: 'Ana' }, student: { name: 'Mateo' } },
    ]);
    const out = await service.getSurveyResultsAdmin(ID);
    expect(out).toEqual({
      sessionIndex: 0,
      sessionCount: 1,
      confirmedCount: 3, responseCount: 2, responseRate: 0.67, attendedCount: 1, attendanceRate: 0.5, eventAverage: 4.67,
      tutors: [
        { tutorId: T2, name: 'Ana', average: null, count: 0 },
        { tutorId: T1, name: 'Luis', average: 4.5, count: 2 },
      ],
      reviews: [
        { id: 'rv1', tutorName: 'Ana', studentName: 'Sofía', rating: 5, comment: 'Genial' },
        { id: 'rv2', tutorName: 'Luis', studentName: 'Sofía', rating: 3, comment: null },
        { id: 'rv3', tutorName: 'Ana', studentName: 'Mateo', rating: 4, comment: null },
      ],
      heardFrom: [
        { value: 'social', count: 0 }, { value: 'friend', count: 0 }, { value: 'calico', count: 0 },
        { value: 'course_group', count: 0 }, { value: 'other', count: 0 },
      ],
      heardFromOther: [],
      recommend: [{ value: 'yes', count: 0 }, { value: 'maybe', count: 0 }, { value: 'no', count: 0 }],
    });
    expect(regRepo.surveyMarketingAnswers).toHaveBeenCalledWith(ID, 0);
    expect(regRepo.surveyAggregates).toHaveBeenCalledWith(ID, 0);
    expect(eventRepo.reviewStatsByTutor).toHaveBeenCalledWith(ID, 0);
    expect(eventRepo.findEventReviews).toHaveBeenCalledWith(ID, 0);
  });

  it('a multi-day repaso: the results of the requested day; a day that does not exist is NOT_FOUND', async () => {
    const day = { startsAt: '2026-10-10T15:00:00.000Z', endsAt: '2026-10-10T17:00:00.000Z', durationHours: null };
    eventRepo.findById.mockResolvedValue(storedEvent({ sessions: [day, { ...day }] }));
    regRepo.surveyAggregates.mockResolvedValue({ confirmedCount: 4, responseCount: 2, attendedCount: 2, eventAverage: 5 });
    eventRepo.reviewStatsByTutor.mockResolvedValue([]);
    eventRepo.findEventReviews.mockResolvedValue([]);

    const out = await service.getSurveyResultsAdmin(ID, 1);
    expect(out).toMatchObject({ sessionIndex: 1, sessionCount: 2, responseCount: 2 });
    expect(regRepo.surveyAggregates).toHaveBeenCalledWith(ID, 1);
    expect(eventRepo.findEventReviews).toHaveBeenCalledWith(ID, 1);

    await expect(service.getSurveyResultsAdmin(ID, 2)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('a one-session event only has survey 0', async () => {
    await expect(service.getSurveyResultsAdmin(ID, 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(regRepo.surveyAggregates).not.toHaveBeenCalled();
  });

  it('lists every heardFrom / recommend option in its fixed order and leaves out the unanswered (null) rows', async () => {
    regRepo.surveyAggregates.mockResolvedValue({ confirmedCount: 9, responseCount: 9, attendedCount: 7, eventAverage: 4 });
    eventRepo.reviewStatsByTutor.mockResolvedValue([]);
    eventRepo.findEventReviews.mockResolvedValue([]);
    regRepo.surveyMarketingAnswers.mockResolvedValue({
      heardFrom: [{ value: 'friend', count: 4 }, { value: null, count: 2 }, { value: 'other', count: 1 }, { value: 'calico', count: 2 }],
      recommend: [{ value: 'no', count: 1 }, { value: 'yes', count: 6 }, { value: null, count: 2 }],
      otherDetails: ['Un profe lo dijo en clase'],
    });

    const out = await service.getSurveyResultsAdmin(ID);

    expect(out.heardFrom).toEqual([
      { value: 'social', count: 0 }, { value: 'friend', count: 4 }, { value: 'calico', count: 2 },
      { value: 'course_group', count: 0 }, { value: 'other', count: 1 },
    ]);
    expect(out.heardFromOther).toEqual(['Un profe lo dijo en clase']);
    expect(out.recommend).toEqual([{ value: 'yes', count: 6 }, { value: 'maybe', count: 0 }, { value: 'no', count: 1 }]);
  });

  it('attendance rate is over responses, not confirmed; 0 without responses', async () => {
    eventRepo.reviewStatsByTutor.mockResolvedValue([]);
    eventRepo.findEventReviews.mockResolvedValue([]);
    regRepo.surveyAggregates.mockResolvedValue({ confirmedCount: 10, responseCount: 4, attendedCount: 3, eventAverage: null });
    expect(await service.getSurveyResultsAdmin(ID)).toMatchObject({ responseRate: 0.4, attendanceRate: 0.75 });
    regRepo.surveyAggregates.mockResolvedValue({ confirmedCount: 10, responseCount: 0, attendedCount: 0, eventAverage: null });
    expect(await service.getSurveyResultsAdmin(ID)).toMatchObject({ responseRate: 0, attendanceRate: 0 });
  });

  it('has no division by zero and null averages without ratings', async () => {
    regRepo.surveyAggregates.mockResolvedValue({ confirmedCount: 0, responseCount: 0, attendedCount: 0, eventAverage: null });
    eventRepo.reviewStatsByTutor.mockResolvedValue([]);
    eventRepo.findEventReviews.mockResolvedValue([]);
    const out = await service.getSurveyResultsAdmin(ID);
    expect(out).toMatchObject({ responseRate: 0, attendanceRate: 0, eventAverage: null, reviews: [] });
    expect(out.tutors.every((t) => t.average === null && t.count === 0)).toBe(true);
  });
});

describe('attendance link', () => {
  const ENDED = new Date(new Date(END).getTime() + 60_000);
  const FREE_ENDED = { status: 'Published', price: '0.00' };

  it('generates a code once the free event ended, and audits it', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent(FREE_ENDED));
    eventRepo.update.mockImplementation(async (id, patch) => storedEvent({ ...FREE_ENDED, ...patch }));

    const out = await service.openAttendanceLink({ adminId: ADMIN, id: ID, now: ENDED });

    expect(eventRepo.update).toHaveBeenCalledWith(ID, { attendanceCode: expect.stringMatching(/^[\w-]{16}$/) });
    expect(out.attendanceCode).toEqual(eventRepo.update.mock.calls[0][1].attendanceCode);
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({
      adminId: ADMIN, action: 'EVENT_ATTENDANCE_LINK', targetId: ID, payload: expect.objectContaining({ open: true }),
    }));
    // The code is what grants access: it never goes into the audit log.
    expect(JSON.stringify(audit.logAction.mock.calls[0][0].payload)).not.toContain(out.attendanceCode);
  });

  it('keeps the code of an open link, so one already shared never breaks', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ ...FREE_ENDED, attendanceCode: 'already-shared' }));

    const out = await service.openAttendanceLink({ adminId: ADMIN, id: ID, now: ENDED });

    expect(out.attendanceCode).toBe('already-shared');
    expect(eventRepo.update).not.toHaveBeenCalled();
    expect(audit.logAction).not.toHaveBeenCalled();
  });

  it.each([
    ['a paid event', { status: 'Published', price: '15000.00' }, ENDED],
    ['an event that has not ended', FREE_ENDED, new Date(new Date(END).getTime() - 60_000)],
    ['a canceled event', { status: 'Canceled', price: '0.00' }, ENDED],
    ['a draft', { status: 'Draft', price: '0.00' }, ENDED],
  ])('refuses %s', async (_label, overrides, now) => {
    eventRepo.findById.mockResolvedValue(storedEvent(overrides));
    await expect(service.openAttendanceLink({ adminId: ADMIN, id: ID, now }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(eventRepo.update).not.toHaveBeenCalled();
  });

  it('closing clears the code and audits it; closing a closed link does nothing', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ ...FREE_ENDED, attendanceCode: 'abc' }));
    eventRepo.update.mockImplementation(async (id, patch) => storedEvent({ ...FREE_ENDED, ...patch }));

    const out = await service.closeAttendanceLink({ adminId: ADMIN, id: ID, now: ENDED });

    expect(out.attendanceCode).toBeNull();
    expect(eventRepo.update).toHaveBeenCalledWith(ID, { attendanceCode: null });
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({
      action: 'EVENT_ATTENDANCE_LINK', payload: expect.objectContaining({ open: false }),
    }));

    jest.clearAllMocks();
    eventRepo.findById.mockResolvedValue(storedEvent({ ...FREE_ENDED, attendanceCode: null }));
    await service.closeAttendanceLink({ adminId: ADMIN, id: ID, now: ENDED });
    expect(eventRepo.update).not.toHaveBeenCalled();
    expect(audit.logAction).not.toHaveBeenCalled();
  });

  it('404 for an unknown event', async () => {
    eventRepo.findById.mockResolvedValue(null);
    await expect(service.openAttendanceLink({ adminId: ADMIN, id: ID, now: ENDED }))
      .rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('updateTutorPay', () => {
  const { invalidateAllMetrics } = require('@/lib/services/admin-metrics.service');
  const ENDED = new Date(new Date(END).getTime() + 60_000);
  const save = (data) => service.updateTutorPay({ adminId: ADMIN, id: ID, data, now: ENDED });

  it('corrects the minimum of a repaso that already finished, touching nothing else', async () => {
    const stored = { status: 'Published', price: '40000.00', tutorMinPayout: '60000.00', tutorsUnpaid: false };
    eventRepo.findById.mockResolvedValue(storedEvent(stored));
    eventRepo.update.mockImplementation(async (id, patch) => storedEvent({ ...stored, ...patch }));

    const out = await save({ tutorMinPayout: 180646, tutorsUnpaid: false });

    expect(eventRepo.update).toHaveBeenCalledWith(ID, { tutorMinPayout: 180646 });
    expect(out).toMatchObject({ tutorMinPayout: 180646, tutorsUnpaid: false, derivedStatus: 'finished' });
    expect(invalidateAllMetrics).toHaveBeenCalledTimes(1);
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({
      adminId: ADMIN,
      action: 'EVENT_UPDATE',
      targetId: ID,
      payload: expect.objectContaining({
        fields: ['tutorMinPayout'],
        before: { tutorMinPayout: 60000, tutorsUnpaid: false },
        after: { tutorMinPayout: 180646, tutorsUnpaid: false },
      }),
    }));
    // Internal to Calico: no Meet, no emails.
    expect(calendar.createEventMeeting).not.toHaveBeenCalled();
    expect(calendar.updateEventMeeting).not.toHaveBeenCalled();
    expect(email.sendEventDetailsTo).not.toHaveBeenCalled();
  });

  it('a free repaso whose tutors "did not charge" gets a payment per tutor', async () => {
    const stored = { status: 'Published', price: '0.00', tutorMinPayout: null, tutorsUnpaid: true };
    eventRepo.findById.mockResolvedValue(storedEvent(stored));
    eventRepo.update.mockImplementation(async (id, patch) => storedEvent({ ...stored, ...patch }));

    const out = await save({ tutorMinPayout: 80000, tutorsUnpaid: false });

    expect(eventRepo.update).toHaveBeenCalledWith(ID, { tutorMinPayout: 80000, tutorsUnpaid: false });
    expect(out).toMatchObject({ tutorMinPayout: 80000, tutorsUnpaid: false });
  });

  it('writes nothing when the pay is already that', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Published', tutorMinPayout: '60000.00', tutorsUnpaid: false }));

    await save({ tutorMinPayout: 60000, tutorsUnpaid: false });

    expect(eventRepo.update).not.toHaveBeenCalled();
    expect(audit.logAction).not.toHaveBeenCalled();
    expect(invalidateAllMetrics).not.toHaveBeenCalled();
  });

  it('refuses a canceled event and 404s an unknown one', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({ status: 'Canceled' }));
    await expect(save({ tutorMinPayout: 80000, tutorsUnpaid: false })).rejects.toMatchObject({ code: 'INVALID_STATE' });

    eventRepo.findById.mockResolvedValue(null);
    await expect(save({ tutorMinPayout: 80000, tutorsUnpaid: false })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(eventRepo.update).not.toHaveBeenCalled();
  });
});

describe('deleteEventReview', () => {
  const REVIEW = { id: 'rv1', tutorId: T1, studentId: 's1', rating: 1, comment: 'Malo' };
  const remove = () => service.deleteEventReview({ adminId: ADMIN, eventId: ID, reviewId: 'rv1' });

  beforeEach(() => {
    eventRepo.findEventReview.mockResolvedValue(REVIEW);
    reviewRepo.deleteReview.mockResolvedValue(undefined);
    reviewRepo.updateTutorReviewStats.mockResolvedValue({});
  });

  it('deletes it, recomputes the tutor rating and keeps what was removed in the audit log', async () => {
    await expect(remove()).resolves.toEqual({ id: 'rv1' });

    expect(eventRepo.findEventReview).toHaveBeenCalledWith(ID, 'rv1');
    expect(reviewRepo.deleteReview).toHaveBeenCalledWith('rv1');
    expect(reviewRepo.updateTutorReviewStats).toHaveBeenCalledWith(T1);
    expect(reviewRepo.deleteReview.mock.invocationCallOrder[0]).toBeLessThan(
      reviewRepo.updateTutorReviewStats.mock.invocationCallOrder[0],
    );
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({
      adminId: ADMIN,
      action: 'EVENT_REVIEW_DELETE',
      targetType: 'Review',
      targetId: 'rv1',
      payload: { eventId: ID, tutorId: T1, studentId: 's1', rating: 1, comment: 'Malo' },
    }));
  });

  it('404 when the review does not belong to this event', async () => {
    eventRepo.findEventReview.mockResolvedValue(null);
    await expect(remove()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(reviewRepo.deleteReview).not.toHaveBeenCalled();
  });

  it('a failed rating recompute is logged and does not undo the deletion', async () => {
    reviewRepo.updateTutorReviewStats.mockRejectedValue(new Error('no profile'));
    await expect(remove()).resolves.toEqual({ id: 'rv1' });
    expect(audit.logAction).toHaveBeenCalled();
  });
});

describe('tutor payouts', () => {
  beforeEach(() => eventRepo.findById.mockResolvedValue(storedEvent()));

  it('lists payouts with numeric amounts', async () => {
    eventRepo.findTutorPayouts.mockResolvedValue([{ id: 'x', amount: '5000.00', tutorId: T1, paidAt: NOW, note: null, tutor: { name: 'Luis', email: 'l@x.co' } }]);
    const out = await service.listTutorPayouts(ID);
    expect(out[0]).toMatchObject({ id: 'x', amount: 5000, tutorName: 'Luis' });
  });

  it('creates and audits a payout for an event tutor', async () => {
    eventRepo.createTutorPayout.mockResolvedValue({ id: 'x', amount: '5000.00', tutorId: T1, paidAt: NOW, note: 'n', tutor: { name: 'Luis', email: 'l@x.co' } });
    finance.resolveTransfer.mockResolvedValue({ accountId: 'acc-bank', paidAt: NOW, proofS3Key: 'finance-proofs/2026-10/x.png' });
    const out = await service.createTutorPayout({
      adminId: ADMIN, eventId: ID, tutorId: T1, amount: 5000, paidAt: NOW, note: 'n',
      accountId: 'acc-bank', proofS3Key: 'finance-proofs/2026-10/x.png', request: null,
    });
    expect(eventRepo.createTutorPayout).toHaveBeenCalledWith({
      eventId: ID, tutorId: T1, amount: 5000, paidAt: NOW, note: 'n', createdById: ADMIN,
      accountId: 'acc-bank', proofS3Key: 'finance-proofs/2026-10/x.png',
    });
    expect(out.amount).toBe(5000);
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({
      action: 'EVENT_TUTOR_PAYOUT', payload: expect.objectContaining({ eventId: ID, tutorId: T1, amount: 5000 }),
    }));
  });

  it('rejects a tutor that is not in the event', async () => {
    await expect(service.createTutorPayout({ adminId: ADMIN, eventId: ID, tutorId: 'other', amount: 1, paidAt: NOW }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'NOT_EVENT_TUTOR' });
    expect(eventRepo.createTutorPayout).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5])('rejects amount %s', async (amount) => {
    await expect(service.createTutorPayout({ adminId: ADMIN, eventId: ID, tutorId: T1, amount, paidAt: NOW }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', field: 'amount' });
  });
});

// ─── Repaso dividido en varios días + Meet y WhatsApp a la vez ───────────

describe('multi-day repasos (sessions) and both links', () => {
  // Bogotá is UTC−5: day 1 = 18 Oct 18:00–20:00, day 2 = 20 Oct 15:00–17:00.
  const S1 = { startsAt: '2026-10-18T23:00:00.000Z', endsAt: '2026-10-19T01:00:00.000Z', durationHours: null };
  const S2 = { startsAt: '2026-10-20T20:00:00.000Z', endsAt: '2026-10-20T22:00:00.000Z', durationHours: null };
  // Hora por confirmar: each day 00:00–23:59 Bogotá plus its duration.
  const T1D = { startsAt: '2026-10-19T05:00:00.000Z', endsAt: '2026-10-20T04:59:00.000Z', durationHours: 2 };
  const T2D = { startsAt: '2026-10-21T05:00:00.000Z', endsAt: '2026-10-22T04:59:00.000Z', durationHours: 3 };
  const WA = 'https://chat.whatsapp.com/abc';

  it('stores the sessions sorted and derives startsAt / endsAt from the first and last one', async () => {
    await service.createEvent({
      adminId: ADMIN,
      // Sent out of order, and with a stale envelope the service must ignore.
      data: draftInput({ sessions: [S2, S1], startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2026-01-01T01:00:00.000Z' }),
    });
    const { data } = eventRepo.create.mock.calls[0][0];
    expect(data.sessions).toEqual([S1, S2]);
    expect(data.startsAt).toEqual(new Date(S1.startsAt));
    expect(data.endsAt).toEqual(new Date(S2.endsAt));
    expect(data.durationHours).toBeNull();
    expect(audit.logAction.mock.calls[0][0].payload.sessions).toEqual([S1, S2]);
  });

  it('a single-session repaso keeps sessions null', async () => {
    await service.createEvent({ adminId: ADMIN, data: draftInput() });
    expect(eventRepo.create.mock.calls[0][0].data.sessions).toBeNull();
  });

  it('accepts days with the time to be confirmed, each with its own duration', async () => {
    await service.createEvent({ adminId: ADMIN, data: draftInput({ timeTbc: true, sessions: [T1D, T2D] }) });
    const { data } = eventRepo.create.mock.calls[0][0];
    expect(data).toMatchObject({ timeTbc: true, durationHours: null, sessions: [T1D, T2D] });
    expect(data.startsAt).toEqual(new Date(T1D.startsAt));
    expect(data.endsAt).toEqual(new Date(T2D.endsAt));
  });

  it.each([
    ['a day without its duration while the time is to be confirmed', { timeTbc: true, sessions: [T1D, { ...T2D, durationHours: null }] }, 'SESSION_DURATION_INVALID'],
    ['two sessions on the same day', { sessions: [S1, { startsAt: '2026-10-19T01:30:00.000Z', endsAt: '2026-10-19T02:30:00.000Z' }] }, 'SESSIONS_SAME_DAY'],
    ['a session longer than 12 hours', { sessions: [S1, { startsAt: S2.startsAt, endsAt: '2026-10-21T09:00:00.000Z' }] }, 'SESSION_TOO_LONG'],
    ['a session that ends before it starts', { sessions: [S1, { startsAt: S2.endsAt, endsAt: S2.startsAt }] }, 'SESSION_ENDS_BEFORE_START'],
    ['a single session in the list', { sessions: [S1] }, 'SESSIONS_COUNT_INVALID'],
  ])('rejects %s', async (_label, overrides, rule) => {
    await expect(service.createEvent({ adminId: ADMIN, data: draftInput(overrides) }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule, field: 'sessions' });
    expect(eventRepo.create).not.toHaveBeenCalled();
  });

  it('an untouched multi-day repaso writes nothing, even with the JSONB key order of Postgres', async () => {
    // jsonb returns keys ordered by length: endsAt, startsAt, durationHours.
    const stored = [S1, S2].map((s) => ({ endsAt: s.endsAt, startsAt: s.startsAt, durationHours: s.durationHours }));
    eventRepo.findById.mockResolvedValue(storedEvent({
      sessions: stored, startsAt: new Date(S1.startsAt), endsAt: new Date(S2.endsAt),
    }));
    await service.updateEvent({ adminId: ADMIN, id: ID, data: { sessions: [S1, S2], startsAt: S1.startsAt, endsAt: S2.endsAt } });
    expect(eventRepo.update).not.toHaveBeenCalled();
  });

  it('going back to a single session clears the sessions', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({
      sessions: [S1, S2], startsAt: new Date(S1.startsAt), endsAt: new Date(S2.endsAt),
    }));
    await service.updateEvent({ adminId: ADMIN, id: ID, data: { sessions: null, startsAt: START, endsAt: END } });
    const patch = eventRepo.update.mock.calls[0][1];
    expect(patch).toMatchObject({ sessions: null, endsAt: new Date(END) });
  });

  it('publishing an autoMeet multi-day repaso books the Meet on the first session', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({
      autoMeet: true, meetingUrl: null, sessions: [S1, S2], startsAt: new Date(S1.startsAt), endsAt: new Date(S2.endsAt),
    }));
    await service.publishEvent({ adminId: ADMIN, id: ID, now: NOW });
    expect(calendar.createEventMeeting).toHaveBeenCalledWith(expect.objectContaining({
      startsAt: new Date(S1.startsAt), endsAt: new Date(S1.endsAt),
    }));
  });

  it('cannot publish once the first session has started, even if later ones are still ahead', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({
      sessions: [S1, S2], startsAt: new Date(S1.startsAt), endsAt: new Date(S2.endsAt),
    }));
    await expect(service.publishEvent({ adminId: ADMIN, id: ID, now: new Date('2026-10-19T00:00:00.000Z') }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', rule: 'STARTS_IN_PAST' });
  });

  it('confirming the hours of a published multi-day repaso creates the Meet and emails the registrants', async () => {
    eventRepo.findById.mockResolvedValue(storedEvent({
      status: 'Published', autoMeet: true, meetingUrl: null, timeTbc: true, sessions: [T1D, T2D],
      startsAt: new Date(T1D.startsAt), endsAt: new Date(T2D.endsAt),
    }));
    surveyRepo.findConfirmedRegistrants.mockResolvedValue([{ id: 'r1', user: { id: 'u1', name: 'Ana', email: 'a@x.co' } }]);
    const confirmed = [
      { startsAt: '2026-10-19T19:00:00.000Z', endsAt: '2026-10-19T21:00:00.000Z' },
      { startsAt: '2026-10-21T19:00:00.000Z', endsAt: '2026-10-21T22:00:00.000Z' },
    ];

    const result = await service.updateEvent({ adminId: ADMIN, id: ID, data: { timeTbc: false, sessions: confirmed } });

    expect(calendar.createEventMeeting).toHaveBeenCalledWith(expect.objectContaining({
      startsAt: new Date(confirmed[0].startsAt), endsAt: new Date(confirmed[0].endsAt),
    }));
    const patch = eventRepo.update.mock.calls[0][1];
    expect(patch).toMatchObject({
      timeTbc: false,
      sessions: confirmed.map((s) => ({ ...s, durationHours: null })),
      startsAt: new Date(confirmed[0].startsAt),
      endsAt: new Date(confirmed[1].endsAt),
      meetingUrl: MEET,
    });
    expect(result.notified).toEqual({ sent: 1, failed: 0 });
  });

  it('keeps the WhatsApp group together with a pasted meeting link', async () => {
    await service.createEvent({ adminId: ADMIN, data: draftInput({ whatsappUrl: WA }) });
    expect(eventRepo.create.mock.calls[0][0].data).toMatchObject({ meetingUrl: 'https://zoom.us/j/123', whatsappUrl: WA });
  });

  it('keeps the WhatsApp group together with the automatic Meet', async () => {
    await service.createEvent({ adminId: ADMIN, data: draftInput({ autoMeet: true, meetingUrl: null, whatsappUrl: WA }) });
    expect(eventRepo.create.mock.calls[0][0].data).toMatchObject({ autoMeet: true, meetingUrl: null, whatsappUrl: WA });
  });

  it('still drops the WhatsApp group of an in-person repaso', async () => {
    await service.createEvent({
      adminId: ADMIN, data: draftInput({ modality: 'InPerson', meetingUrl: null, location: 'ML 101', whatsappUrl: WA }),
    });
    expect(eventRepo.create.mock.calls[0][0].data).toMatchObject({ whatsappUrl: null, location: 'ML 101' });
  });
});
