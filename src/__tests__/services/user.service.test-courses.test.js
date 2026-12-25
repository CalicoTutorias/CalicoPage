/**
 * @jest-environment node
 *
 * Public tutor listing without the test courses.
 */

jest.mock('@/lib/repositories/user.repository', () => ({ findAllTutors: jest.fn() }));
jest.mock('@/lib/repositories/review.repository', () => ({}));
jest.mock('@/lib/services/tutor-listing.service', () => ({ filterListedTutors: jest.fn(async (list) => list) }));
jest.mock('@/lib/services/email.service', () => ({}));
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));

const userRepository = require('@/lib/repositories/user.repository');
const { getAllTutors } = require('@/lib/services/user.service');

const tutor = (id, ...codes) => ({ id, tutorProfile: { tutorCourses: codes.map((code) => ({ course: { code } })) } });
const codesOf = (t) => t.tutorProfile.tutorCourses.map((tc) => tc.course.code);

beforeEach(() => {
  userRepository.findAllTutors.mockResolvedValue([
    tutor('both', 'MATE1203', 'TEST123'), tutor('only-test', 'TEST123'), tutor('real', 'ISIS1225'),
  ]);
});

it('test_should_hide_test_courses_and_tutors_who_teach_nothing_else', async () => {
  const { tutors } = await getAllTutors();
  expect(tutors.map((t) => [t.id, codesOf(t)])).toEqual([['both', ['MATE1203']], ['real', ['ISIS1225']]]);
});

it('test_should_keep_everything_for_an_admin', async () => {
  const { tutors } = await getAllTutors(100, { includeTest: true });
  expect(tutors.map((t) => t.id)).toEqual(['both', 'only-test', 'real']);
});
