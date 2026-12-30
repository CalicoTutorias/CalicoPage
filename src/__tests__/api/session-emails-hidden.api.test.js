/**
 * Tutor and students talk through the chat: no response gives one the other's
 * email. Admins do receive them.
 *
 * @jest-environment node
 */

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    user: { findMany: jest.fn().mockResolvedValue([]) },
    studentReview: { findMany: jest.fn().mockResolvedValue([]) },
  },
}));
jest.mock('@/lib/auth/middleware', () => ({ authenticateRequest: jest.fn() }));
jest.mock('@/lib/auth/guards', () => ({ isAdmin: jest.fn(), requireTutor: jest.fn() }));
jest.mock('@/lib/repositories/payment.repository', () => ({ findById: jest.fn() }));
jest.mock('@/lib/services/session.service', () => ({
  ...jest.requireActual('@/lib/services/session.service'),
  getSessionById: jest.fn(),
  completeSession: jest.fn(),
}));
jest.mock('@/lib/services/tutor-confirmation.service', () => ({ answer: jest.fn() }));

const { authenticateRequest } = require('@/lib/auth/middleware');
const { isAdmin, requireTutor } = require('@/lib/auth/guards');
const paymentRepo = require('@/lib/repositories/payment.repository');
const sessionService = require('@/lib/services/session.service');
const tutorConfirmationService = require('@/lib/services/tutor-confirmation.service');

const TUTOR = { id: 'tutor', name: 'Andrés', email: 'andres@x.co' };
const STUDENT = { id: 'student', name: 'Laura', email: 'laura@x.co' };

const makeSession = () => ({
  id: 's1',
  tutorId: 'tutor',
  sessionType: 'Individual',
  tutor: { ...TUTOR },
  participants: [{ studentId: 'student', student: { ...STUDENT } }],
  payments: [],
});
const ctx = { params: Promise.resolve({ id: 's1' }) };
const req = () => new Request('http://x/api');

beforeEach(() => {
  isAdmin.mockResolvedValue(false);
  sessionService.getSessionById.mockImplementation(async () => makeSession());
});

describe('GET /api/sessions/[id]', () => {
  const { GET } = require('@/app/api/sessions/[id]/route');
  const read = async (sub) => {
    authenticateRequest.mockResolvedValue({ sub });
    return JSON.stringify(await (await GET(req(), ctx)).json());
  };

  it('test_should_give_the_tutor_the_name_but_not_the_email_of_the_student', async () => {
    const body = await read('tutor');
    expect(body).toContain('Laura');
    expect(body).not.toContain(STUDENT.email);
  });

  it('test_should_give_the_student_the_name_but_not_the_email_of_the_tutor', async () => {
    const body = await read('student');
    expect(body).toContain('Andrés');
    expect(body).not.toContain(TUTOR.email);
  });

  it('test_should_keep_both_emails_for_an_admin', async () => {
    isAdmin.mockResolvedValue(true);
    const body = await read('admin');
    expect(body).toContain(STUDENT.email);
    expect(body).toContain(TUTOR.email);
  });
});

it.each([
  ['accept', () => tutorConfirmationService.answer.mockResolvedValue({ session: makeSession(), changed: true })],
  ['reject', () => tutorConfirmationService.answer.mockResolvedValue({ session: makeSession(), changed: true })],
  ['complete', () => sessionService.completeSession.mockResolvedValue(makeSession())],
])('test_should_not_return_the_students_email_from_%s', async (path, given) => {
  const { PUT } = require(`@/app/api/sessions/[id]/${path}/route`);
  requireTutor.mockResolvedValue({ sub: 'tutor' });
  given();
  const body = await (await PUT(req(), ctx)).json();
  expect(body.session.participants[0].student).toEqual({ id: 'student', name: 'Laura' });
});

it.each([
  ['student', TUTOR.email, STUDENT.email],
  ['tutor', STUDENT.email, TUTOR.email],
])('test_should_not_give_the_%s_the_other_email_in_a_payment', async (sub, hidden, own) => {
  const { GET } = require('@/app/api/payments/[id]/route');
  authenticateRequest.mockResolvedValue({ sub });
  paymentRepo.findById.mockResolvedValue({
    id: 'p1', studentId: 'student', tutorId: 'tutor', amount: 1, student: { ...STUDENT }, tutor: { ...TUTOR },
  });
  const body = JSON.stringify(await (await GET(req(), ctx)).json());
  expect(body).not.toContain(hidden);
  expect(body).toContain(own);
});
