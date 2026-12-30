/**
 * Integration-style unit tests for session.service.bookPaidSession — the
 * domain API invoked from the Wompi webhook on APPROVED transactions.
 *
 * Collaborators are mocked at the module boundary so we exercise the real
 * validation and the request to the tutor inside session.service.
 */

jest.mock('@/lib/repositories/session.repository', () => ({
  createSessionWithParticipant: jest.fn(),
  findById: jest.fn(),
  sumTutorSessionMinutesOnDate: jest.fn(),
  findByTutorInRange: jest.fn(),
}));
jest.mock('@/lib/repositories/availability.repository', () => ({
  findScheduleByUserId: jest.fn(),
  findAvailabilityByDay: jest.fn(),
}));
jest.mock('@/lib/repositories/user.repository', () => ({
  findById: jest.fn(),
}));
jest.mock('@/lib/repositories/academic.repository', () => ({
  findTutorCourse: jest.fn(() => Promise.resolve({ status: 'Approved' })),
}));
jest.mock('@/lib/repositories/review.repository', () => ({
  upsertReview: jest.fn(),
  createPendingReview: jest.fn(),
  getAverageScore: jest.fn(),
}));
jest.mock('@/lib/services/notification.service', () => ({
  notifyPendingSessionRequest: jest.fn(() => Promise.resolve()),
  notifySessionCancelled: jest.fn(),
  notifySessionCompleted: jest.fn(),
  notifyStudentJoinedGroup: jest.fn(),
}));
jest.mock('@/lib/services/email.service', () => ({
  sendSessionConfirmedEmail: jest.fn(() => Promise.resolve()),
  sendTutorConfirmationEmail: jest.fn(() => Promise.resolve()),
}));
jest.mock('@/lib/services/calico-calendar.service', () => ({
  createTutoringSessionEvent: jest.fn(),
  cancelTutoringSessionEvent: jest.fn(),
}));
jest.mock('@vercel/functions', () => ({ waitUntil: jest.fn() }));
jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    session: { update: jest.fn(() => Promise.resolve()) },
  },
}));

const sessionRepo = require('@/lib/repositories/session.repository');
const availabilityRepo = require('@/lib/repositories/availability.repository');
const userRepo = require('@/lib/repositories/user.repository');
const academicRepo = require('@/lib/repositories/academic.repository');
const reviewRepo = require('@/lib/repositories/review.repository');
const notificationService = require('@/lib/services/notification.service');
const emailService = require('@/lib/services/email.service');
const calicoCalendar = require('@/lib/services/calico-calendar.service');
const { waitUntil } = require('@vercel/functions');
const sessionService = require('@/lib/services/session.service');

// Wed 2026-04-15, 15:00Z = 10:00 America/Bogota (UTC-5). Weekday (getDay) = 3.
const START = new Date('2026-04-15T15:00:00.000Z');
const END = new Date('2026-04-15T16:00:00.000Z');

function makeParticipantFixture() {
  return {
    id: 'sess_1',
    tutorId: 99,
    status: 'Pending',
    startTimestamp: START,
    endTimestamp: END,
    course: { name: 'Cálculo' },
    googleMeetLink: '',
    tutor: { id: 99, name: 'Carlos Tutor', email: 'carlos@test.co' },
    participants: [
      { studentId: 42, student: { id: 42, name: 'Laura', email: 'laura@test.co' } },
    ],
  };
}

function stubHappyPathMocks({ withParticipants = true } = {}) {
  userRepo.findById.mockImplementation((id) => {
    if (id === 99) return Promise.resolve({ id: 99, name: 'Carlos Tutor', email: 'carlos@test.co', isTutorApproved: true });
    if (id === 42) return Promise.resolve({ id: 42, name: 'Laura', email: 'laura@test.co' });
    return Promise.resolve(null);
  });
  availabilityRepo.findScheduleByUserId.mockResolvedValue({
    timezone: 'America/Bogota',
    bufferTime: 15,
    maxHoursPerDay: 5,
    autoAcceptSession: true, // ignored: every paid session waits for its tutor
  });
  // Block on Wed 09:00–12:00 (stored as @db.Time, i.e. string hh:mm:ss works)
  availabilityRepo.findAvailabilityByDay.mockResolvedValue([
    { dayOfWeek: 3, startTime: '09:00:00', endTime: '12:00:00' },
  ]);
  sessionRepo.sumTutorSessionMinutesOnDate.mockResolvedValue(0);

  const createdSession = {
    id: 'sess_1',
    tutorId: 99,
    status: 'Pending',
    startTimestamp: START,
    endTimestamp: END,
    participants: withParticipants
      ? [{ studentId: 42, student: { id: 42, name: 'Laura', email: 'laura@test.co' } }]
      : [],
    course: { name: 'Cálculo' },
  };
  sessionRepo.createSessionWithParticipant.mockResolvedValue(createdSession);
  sessionRepo.findById.mockResolvedValue({
    ...makeParticipantFixture(),
  });
  reviewRepo.upsertReview.mockResolvedValue({ id: 'rev_1' });
  calicoCalendar.createTutoringSessionEvent.mockResolvedValue({
    success: true,
    eventId: 'evt_1',
    meetLink: 'https://meet.google.com/abc-defg-hij',
  });
}

process.env.JWT_SECRET = 'test-secret'; // signs the links of the request to the tutor

beforeEach(() => {
  jest.clearAllMocks();
});

describe('bookPaidSession — happy path', () => {
  beforeEach(stubHappyPathMocks);

  const book = () => sessionService.bookPaidSession({
    studentId: 42,
    tutorId: 99,
    courseId: 'course-uuid',
    startTimestamp: START,
    endTimestamp: END,
    topicsToReview: 'Derivadas',
  });

  it('creates the session waiting for its tutor, whatever schedule.autoAcceptSession says', async () => {
    await book();

    expect(sessionRepo.createSessionWithParticipant).toHaveBeenCalledTimes(1);
    const [sessionData, studentId, buffer] = sessionRepo.createSessionWithParticipant.mock.calls[0];
    expect(sessionData).toMatchObject({ status: 'Pending', tutorId: 99, topicsToReview: 'Derivadas', confirmationRequestedAt: expect.any(Date) });
    expect(studentId).toBe(42);
    expect(buffer).toBe(15);
  });

  it('tells nobody it is confirmed: no calendar event, no confirmation email', async () => {
    await book();

    expect(calicoCalendar.createTutoringSessionEvent).not.toHaveBeenCalled();
    expect(emailService.sendSessionConfirmedEmail).not.toHaveBeenCalled();
  });

  it('asks the tutor by email, with a link for each answer, and in the app', async () => {
    await book();
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));

    expect(emailService.sendTutorConfirmationEmail).toHaveBeenCalledTimes(1);
    const [to, kind, params] = emailService.sendTutorConfirmationEmail.mock.calls[0];
    expect([to.email, kind]).toEqual(['carlos@test.co', 'request']);
    expect(params).toMatchObject({ courseName: 'Cálculo', studentName: 'Laura' });
    expect(params.confirmLink).toMatch(/\/responder-tutoria\/.+\?respuesta=confirmar$/);
    expect(params.declineLink).toMatch(/\/responder-tutoria\/.+\?respuesta=denegar$/);
    expect(notificationService.notifyPendingSessionRequest).toHaveBeenCalledWith(expect.objectContaining({ id: 'sess_1', tutorId: 99 }), 'Laura');
  });

  it('hands the request to waitUntil so Vercel does not freeze it mid-flight', async () => {
    // Regression: a booking on 2026-10-16 created the in-app notifications but
    // Brevo never received the send request — the fire-and-forget fetch died
    // when the serverless response was sent.
    let answerFromBrevo;
    emailService.sendTutorConfirmationEmail.mockImplementationOnce(() => new Promise((resolve) => { answerFromBrevo = resolve; }));

    await book();

    let settled = false;
    Promise.all(waitUntil.mock.calls.map(([promise]) => promise)).then(() => { settled = true; });
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(false);
    answerFromBrevo({ success: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(true);
  });

  it('a failing email does not undo the booking', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    emailService.sendTutorConfirmationEmail.mockRejectedValueOnce(new Error('Brevo is down'));
    await expect(book()).resolves.toMatchObject({ id: 'sess_1' });
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('bookPaidSession — validation & error propagation', () => {
  it('rejects self-booking (SELF_BOOKING)', async () => {
    await expect(
      sessionService.bookPaidSession({
        studentId: 7,
        tutorId: 7,
        courseId: 'c',
        startTimestamp: START,
        endTimestamp: END,
      }),
    ).rejects.toMatchObject({ code: 'SELF_BOOKING' });
  });

  it('rejects unapproved tutors (TUTOR_NOT_APPROVED)', async () => {
    userRepo.findById.mockResolvedValueOnce({ id: 99, isTutorApproved: false });

    await expect(
      sessionService.bookPaidSession({
        studentId: 42,
        tutorId: 99,
        courseId: 'c',
        startTimestamp: START,
        endTimestamp: END,
      }),
    ).rejects.toMatchObject({ code: 'TUTOR_NOT_APPROVED' });
  });

  // 2026-10-17: an approved charge for a :15 slot was refused with
  // INVALID_TIMES and stranded. Slot rules are enforced before charging
  // (create-intent → assertSlotBookable); after the charge they only warn.
  it('honours a PAID booking outside availability / off the minute marks, and warns', async () => {
    stubHappyPathMocks();
    availabilityRepo.findAvailabilityByDay.mockResolvedValue([]);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const offMarkStart = new Date('2026-04-15T15:15:00.000Z'); // 10:15 Bogotá
    const offMarkEnd = new Date('2026-04-15T16:15:00.000Z');

    const session = await sessionService.bookPaidSession({
      studentId: 42,
      tutorId: 99,
      courseId: 'course-uuid',
      startTimestamp: offMarkStart,
      endTimestamp: offMarkEnd,
    });

    expect(session.id).toBe('sess_1');
    expect(sessionRepo.createSessionWithParticipant).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'Pending', startTimestamp: offMarkStart }),
      42,
      15,
      { withinTransaction: undefined },
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('INVALID_TIMES, OUTSIDE_AVAILABILITY'));
    warn.mockRestore();
  });

  // The tutor can pause the course between the student's checkout and Wompi's approval.
  it('honours a PAID booking for a course the tutor paused meanwhile, and warns', async () => {
    stubHappyPathMocks();
    academicRepo.findTutorCourse.mockResolvedValueOnce({ status: 'Paused' });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const session = await sessionService.bookPaidSession({
      studentId: 42,
      tutorId: 99,
      courseId: 'course-uuid',
      startTimestamp: START,
      endTimestamp: END,
    });

    expect(session.id).toBe('sess_1');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('COURSE_NOT_OFFERED'));
    warn.mockRestore();
  });

  it('an UNPAID booking still refuses slots outside availability (OUTSIDE_AVAILABILITY)', async () => {
    stubHappyPathMocks();
    availabilityRepo.findAvailabilityByDay.mockResolvedValue([]);

    await expect(
      sessionService.createSession(42, {
        tutorId: 99,
        courseId: 'course-uuid',
        startTimestamp: START,
        endTimestamp: END,
      }),
    ).rejects.toMatchObject({ code: 'OUTSIDE_AVAILABILITY' });

    expect(sessionRepo.createSessionWithParticipant).not.toHaveBeenCalled();
  });

  it('propagates SESSION_CONFLICT thrown by the repository', async () => {
    stubHappyPathMocks();
    const conflict = new Error('Slot taken');
    conflict.code = 'SESSION_CONFLICT';
    sessionRepo.createSessionWithParticipant.mockRejectedValueOnce(conflict);

    await expect(
      sessionService.bookPaidSession({
        studentId: 42,
        tutorId: 99,
        courseId: 'course-uuid',
        startTimestamp: START,
        endTimestamp: END,
      }),
    ).rejects.toMatchObject({ code: 'SESSION_CONFLICT' });

    // no downstream effects if session creation failed
    expect(emailService.sendTutorConfirmationEmail).not.toHaveBeenCalled();
    expect(notificationService.notifyPendingSessionRequest).not.toHaveBeenCalled();
  });
});

describe('assertSlotBookable — pre-charge check', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stubHappyPathMocks();
    sessionRepo.findByTutorInRange.mockResolvedValue([]);
    // The fixtures use a fixed date; the pre-charge check refuses past starts.
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-14T12:00:00.000Z').getTime());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Guards charging for a session that already happened.
  it('refuses a start that is not in the future with INVALID_TIMES, before any overlap query', async () => {
    Date.now.mockReturnValue(new Date('2026-04-15T15:30:00.000Z').getTime());

    await expect(
      sessionService.assertSlotBookable(42, { tutorId: 99, startTimestamp: START, endTimestamp: END }),
    ).rejects.toMatchObject({ code: 'INVALID_TIMES', message: 'La sesión debe empezar en el futuro' });
    expect(sessionRepo.findByTutorInRange).not.toHaveBeenCalled();
  });

  it('passes a valid slot without creating anything', async () => {
    await expect(
      sessionService.assertSlotBookable(42, { tutorId: 99, startTimestamp: START, endTimestamp: END }),
    ).resolves.toMatchObject({ start: START, end: END });
    expect(sessionRepo.createSessionWithParticipant).not.toHaveBeenCalled();
  });

  it('refuses a course the tutor paused before the student pays', async () => {
    academicRepo.findTutorCourse.mockResolvedValueOnce({ status: 'Paused' });
    await expect(
      sessionService.assertSlotBookable(42, { tutorId: 99, courseId: 'course-uuid', startTimestamp: START, endTimestamp: END }),
    ).rejects.toMatchObject({ code: 'COURSE_NOT_OFFERED' });
    expect(academicRepo.findTutorCourse).toHaveBeenCalledWith(99, 'course-uuid');
  });

  it('refuses a slot off the minute marks with INVALID_TIMES', async () => {
    await expect(
      sessionService.assertSlotBookable(42, {
        tutorId: 99,
        startTimestamp: new Date('2026-04-15T15:15:00.000Z'),
        endTimestamp: new Date('2026-04-15T16:15:00.000Z'),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_TIMES' });
  });

  it('refuses an overlapping session (buffer included) with SESSION_CONFLICT', async () => {
    sessionRepo.findByTutorInRange.mockResolvedValue([{ id: 'other' }]);
    await expect(
      sessionService.assertSlotBookable(42, { tutorId: 99, startTimestamp: START, endTimestamp: END }),
    ).rejects.toMatchObject({ code: 'SESSION_CONFLICT' });
    const [, from, to] = sessionRepo.findByTutorInRange.mock.calls[0];
    expect(from.toISOString()).toBe('2026-04-15T14:45:00.000Z');
    expect(to.toISOString()).toBe('2026-04-15T16:15:00.000Z');
  });
});
