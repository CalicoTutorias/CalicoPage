/**
 * @jest-environment node
 *
 * Private data that public or demoted callers must not receive.
 */

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    $queryRaw: jest.fn(),
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    tutorProfile: { findUnique: jest.fn() },
    tutorCourse: { findMany: jest.fn() },
    schedule: { findUnique: jest.fn() },
    review: { findMany: jest.fn() },
    studentReview: { findMany: jest.fn() },
  },
}));
jest.mock('@/lib/auth/middleware', () => ({ authenticateRequest: jest.fn(), tryAuthenticateRequest: jest.fn() }));
jest.mock('@/lib/services/user.service', () => ({ getUserById: jest.fn() }));
jest.mock('@/lib/services/session.service', () => ({ getSessionById: jest.fn() }));
jest.mock('@/lib/services/review.service', () => ({
  getRatingByCourseMap: jest.fn(async () => new Map()),
  getReviewStats: jest.fn(async () => ({ average: 0, count: 0 })),
}));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));

const prisma = require('@/lib/prisma').default;
const { authenticateRequest, tryAuthenticateRequest } = require('@/lib/auth/middleware');
const userService = require('@/lib/services/user.service');
const sessionService = require('@/lib/services/session.service');
const { findPublicTutorCourses } = require('@/lib/repositories/academic.repository');
const { findBySession } = require('@/lib/repositories/review.repository');
const { GET: getUser } = require('@/app/api/users/[id]/route');
const { GET: getSession } = require('@/app/api/sessions/[id]/route');
const { GET: getTutor } = require('@/app/api/tutors/[id]/route');
const { GET: getDbHealth } = require('@/app/api/health/db/route');

const ctx = (id) => ({ params: Promise.resolve({ id }) });
const req = () => new Request('http://localhost/api/x');

/** The token still says ADMIN; what counts is the role in the database. */
function signInWithAdminToken(dbRole) {
  const auth = { sub: 'caller', role: 'ADMIN' };
  authenticateRequest.mockResolvedValue(auth);
  tryAuthenticateRequest.mockResolvedValue(auth);
  prisma.user.findUnique.mockResolvedValue({ role: dbRole, isActive: true });
}

beforeEach(() => {
  jest.clearAllMocks();
  userService.getUserById.mockResolvedValue({ id: 'other', name: 'Otro', email: 'otro@x.co' });
  sessionService.getSessionById.mockResolvedValue({ id: 's1', tutorId: 't1', participants: [] });
  prisma.studentReview.findMany.mockResolvedValue([]);
  prisma.schedule.findUnique.mockResolvedValue(null);
  prisma.tutorProfile.findUnique.mockResolvedValue({
    userId: 't1', user: { name: 'Tutor', email: 'tutor@x.co' }, tutorCourses: [], totalEarning: '90000',
  });
});

it('test_should_treat_a_demoted_admin_as_anyone_else_even_with_an_old_token', async () => {
  signInWithAdminToken('STUDENT');
  expect((await (await getUser(req(), ctx('other'))).json()).user.email).toBeUndefined();
  expect((await getSession(req(), ctx('s1'))).status).toBe(403);
  const { tutor } = await (await getTutor(req(), ctx('t1'))).json();
  expect(tutor.email).toBeUndefined();
  expect(tutor.totalEarning).toBeUndefined();
});

it('test_should_keep_the_full_view_for_a_current_admin', async () => {
  signInWithAdminToken('ADMIN');
  expect((await (await getUser(req(), ctx('other'))).json()).user.email).toBe('otro@x.co');
  expect((await getSession(req(), ctx('s1'))).status).toBe(200);
  expect((await (await getTutor(req(), ctx('t1'))).json()).tutor.totalEarning).toBe(90000);
});

it('test_should_list_only_offered_courses_without_the_application_video', async () => {
  await findPublicTutorCourses('t1');
  const query = prisma.tutorCourse.findMany.mock.calls[0][0];
  expect(query.where).toEqual({ tutorId: 't1', status: 'Approved' });
  expect(query.select).not.toHaveProperty('workSampleUrl');
  expect(query).not.toHaveProperty('include');
});

it('test_should_read_session_reviews_without_emails_and_only_the_students_own', async () => {
  await findBySession('s1', { studentId: 'st1' });
  const query = prisma.review.findMany.mock.calls[0][0];
  expect(query.where).toEqual({ sessionId: 's1', studentId: 'st1' });
  expect(JSON.stringify(query.include)).not.toContain('email');
});

it('test_should_not_reveal_the_database_host_when_it_is_down', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  prisma.$queryRaw.mockRejectedValue(new Error("Can't reach database server at db.example:5432"));
  const res = await getDbHealth();
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ ok: false, error: 'DB_UNAVAILABLE', latencyMs: expect.any(Number) });
  log.mockRestore();
});
