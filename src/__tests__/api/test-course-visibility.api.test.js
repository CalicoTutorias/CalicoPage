/**
 * @jest-environment node
 *
 * The test courses (TEST123) are only for the admins: nobody else gets them
 * from the catalogue, by id, with their available times or in a tutor listing.
 */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findUnique: jest.fn() } } }));
jest.mock('@/lib/auth/middleware', () => ({ tryAuthenticateRequest: jest.fn() }));
jest.mock('@/lib/auth/guards', () => ({ requireAdminUser: jest.fn() }));
jest.mock('@/lib/services/academic.service', () => ({
  getAllCourses: jest.fn(),
  getPublicTutorCourses: jest.fn(),
  getCourseById: jest.fn(),
  getCourseCode: jest.fn(),
}));
jest.mock('@/lib/services/course-availability.service', () => ({ getCourseAvailability: jest.fn() }));
jest.mock('@/lib/services/user.service', () => ({ getAllTutors: jest.fn(), getTutorsByCourse: jest.fn() }));

const prisma = require('@/lib/prisma').default;
const { tryAuthenticateRequest } = require('@/lib/auth/middleware');
const academicService = require('@/lib/services/academic.service');
const { getCourseAvailability } = require('@/lib/services/course-availability.service');
const userService = require('@/lib/services/user.service');
const { GET: getCatalogue } = require('@/app/api/courses/route');
const { GET: getCourse } = require('@/app/api/courses/[id]/route');
const { GET: getAvailability } = require('@/app/api/courses/[id]/availability/route');
const { GET: getTutors } = require('@/app/api/users/tutors/route');

const TEST_COURSE = { id: 'c-test', code: 'TEST123', name: 'TEST' };
const REAL_COURSE = { id: 'c-real', code: 'MATE1203', name: 'Cálculo' };
const AVAILABILITY = { tutors: [{ id: 't1' }], slots: [{ startTimestamp: 'x' }] };

const request = (path) => new Request(`http://localhost/api/${path}`);
const params = (id) => ({ params: Promise.resolve({ id }) });

/** @param {null | { role: string, isActive?: boolean }} viewer */
function signInAs(viewer) {
  tryAuthenticateRequest.mockResolvedValue(viewer ? { sub: 'u1' } : null);
  prisma.user.findUnique.mockResolvedValue(viewer && { isActive: true, ...viewer });
}

beforeEach(() => {
  jest.clearAllMocks();
  academicService.getAllCourses.mockResolvedValue([REAL_COURSE]);
  getCourseAvailability.mockResolvedValue(AVAILABILITY);
  userService.getAllTutors.mockResolvedValue({ success: true, tutors: [] });
  userService.getTutorsByCourse.mockResolvedValue({ success: true, tutors: [{ id: 't1' }] });
});

const OUTSIDERS = [
  ['a visitor', null],
  ['a student', { role: 'STUDENT' }],
  ['a disabled admin', { role: 'ADMIN', isActive: false }],
];

describe.each(OUTSIDERS)('for %s', (_name, viewer) => {
  beforeEach(() => signInAs(viewer));

  it('test_should_leave_test_courses_out_of_the_catalogue_even_when_asked', async () => {
    await getCatalogue(request('courses?includeTest=1'));
    expect(academicService.getAllCourses).toHaveBeenCalledWith(undefined, { includeTest: false });
  });

  it('test_should_answer_404_for_the_test_course', async () => {
    academicService.getCourseById.mockResolvedValue(TEST_COURSE);
    expect((await getCourse(request('courses/c-test'), params('c-test'))).status).toBe(404);
  });

  it('test_should_offer_no_times_nor_tutors_for_the_test_course', async () => {
    academicService.getCourseCode.mockResolvedValue({ code: 'TEST123' });
    const body = await (await getAvailability(request('courses/c-test/availability'), params('c-test'))).json();
    expect(body).toEqual({ success: true, tutors: [], slots: [] });
    expect(getCourseAvailability).not.toHaveBeenCalled();

    const listing = await (await getTutors(request('users/tutors?courseId=c-test'))).json();
    expect(listing.tutors).toEqual([]);
  });
});

describe('for an admin', () => {
  beforeEach(() => signInAs({ role: 'ADMIN' }));

  it('test_should_include_test_courses_without_letting_the_cdn_keep_the_answer', async () => {
    const response = await getCatalogue(request('courses?includeTest=1'));
    expect(academicService.getAllCourses).toHaveBeenCalledWith(undefined, { includeTest: true });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('test_should_open_the_test_course_and_its_times', async () => {
    academicService.getCourseById.mockResolvedValue(TEST_COURSE);
    academicService.getCourseCode.mockResolvedValue({ code: 'TEST123' });
    const response = await getCourse(request('courses/c-test'), params('c-test'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');

    const body = await (await getAvailability(request('courses/c-test/availability'), params('c-test'))).json();
    expect(body).toEqual({ success: true, ...AVAILABILITY });
  });
});

it('test_should_keep_ordinary_courses_public_cached_and_without_a_role_lookup', async () => {
  signInAs(null);
  academicService.getCourseById.mockResolvedValue(REAL_COURSE);
  const catalogue = await getCatalogue(request('courses'));
  const course = await getCourse(request('courses/c-real'), params('c-real'));
  expect(catalogue.headers.get('Cache-Control')).toMatch(/^public, s-maxage=/);
  expect(course.headers.get('Cache-Control')).toMatch(/^public, s-maxage=/);
  expect(prisma.user.findUnique).not.toHaveBeenCalled();
});
