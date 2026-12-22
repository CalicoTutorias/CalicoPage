/**
 * @jest-environment node
 *
 * course-notify.service.getRecruitmentDemand — tablero de reclutamiento.
 */

jest.mock('@/lib/repositories/course-notify.repository', () => ({
  findOpenDemandByCourse: jest.fn(),
  countRecruitableTutorsByCourse: jest.fn(),
}));
jest.mock('@/lib/repositories/academic.repository', () => ({}));
jest.mock('@/lib/repositories/user.repository', () => ({}));
jest.mock('@/lib/services/email.service', () => ({ sendCourseAvailableNotificationEmail: jest.fn() }));
jest.mock('@/lib/services/tutor-listing.service', () => ({
  countListedTutorsForCourse: jest.fn(),
  countListedTutorsForCourses: jest.fn(),
}));

const repo = require('@/lib/repositories/course-notify.repository');
const listing = require('@/lib/services/tutor-listing.service');
const { getRecruitmentDemand } = require('@/lib/services/course-notify.service');

const row = (over) => ({
  courseId: 'c', courseCode: 'X', courseName: 'X', waiting: 1, oldestAt: new Date('2026-11-01'),
  approvedTutors: 0, pendingRequests: 0, ...over,
});

it('puts courses nobody offers first, then by students waiting, then by oldest wait', async () => {
  repo.findOpenDemandByCourse.mockResolvedValue([
    row({ courseId: 'covered', waiting: 9 }),
    row({ courseId: 'few', waiting: 2 }),
    row({ courseId: 'many', waiting: 6, approvedTutors: 1 }),
    row({ courseId: 'few-older', waiting: 2, oldestAt: new Date('2026-10-01') }),
  ]);
  listing.countListedTutorsForCourses.mockResolvedValue(new Map([['covered', 1]]));
  repo.countRecruitableTutorsByCourse.mockResolvedValue(new Map());

  const demand = await getRecruitmentDemand();

  expect(demand.map((d) => d.courseId)).toEqual(['many', 'few-older', 'few', 'covered']);
  expect(demand.find((d) => d.courseId === 'covered')).toMatchObject({ listedTutors: 1, needsTutor: false });
  // Aprobado pero sin disponibilidad: sigue sin tutor visible.
  expect(demand.find((d) => d.courseId === 'many')).toMatchObject({ approvedTutors: 1, listedTutors: 0, needsTutor: true });
  expect(listing.countListedTutorsForCourses).toHaveBeenCalledWith(['covered', 'few', 'many', 'few-older']);
});

// F9.2: el botón "Avisar a tutores" solo va en las materias sin tutor visible.
it('counts tutors to notify only for courses with no visible tutor', async () => {
  repo.findOpenDemandByCourse.mockResolvedValue([
    row({ courseId: 'covered' }),
    row({ courseId: 'open' }),
    row({ courseId: 'invited' }),
  ]);
  listing.countListedTutorsForCourses.mockResolvedValue(new Map([['covered', 2]]));
  const lastInvitedAt = new Date('2026-12-20T15:00:00Z');
  repo.countRecruitableTutorsByCourse.mockResolvedValue(new Map([
    ['open', { recruitableTutors: 4, lastInvitedAt: null }],
    ['invited', { recruitableTutors: 0, lastInvitedAt }],
  ]));

  const demand = await getRecruitmentDemand();

  expect(repo.countRecruitableTutorsByCourse).toHaveBeenCalledWith(
    ['open', 'invited'],
    expect.objectContaining({ inviteType: 'course_recruit_invite', since: expect.any(Date) }),
  );
  const byId = Object.fromEntries(demand.map((d) => [d.courseId, d]));
  expect(byId.open).toMatchObject({ recruitableTutors: 4, lastInvitedAt: null });
  expect(byId.invited).toMatchObject({ recruitableTutors: 0, lastInvitedAt });
  expect(byId.covered).toMatchObject({ recruitableTutors: 0, lastInvitedAt: null, needsTutor: false });
});

it('skips the recruit query when every course has a visible tutor', async () => {
  repo.findOpenDemandByCourse.mockResolvedValue([row({ courseId: 'covered' })]);
  listing.countListedTutorsForCourses.mockResolvedValue(new Map([['covered', 1]]));
  repo.countRecruitableTutorsByCourse.mockClear();

  await getRecruitmentDemand();

  expect(repo.countRecruitableTutorsByCourse).not.toHaveBeenCalled();
});
