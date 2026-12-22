/**
 * Plan F9.2: "Avisar a tutores" in admin → Personas → Reclutamiento, against a
 * real Postgres. Who gets the notice is one raw-SQL rule (career by the
 * tutor's own major or by a course they already teach; nobody who already
 * has the course in any state), shared by the send and by the board count,
 * and the margin per tutor and course reads a JSON field of the
 * notifications. Mocked repositories cannot check any of that.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import * as emailService from '@/lib/services/email.service';
import {
  getRecruitableTutorsByCourse,
  recruitDayStart,
  sendCourseRecruitInvites,
} from '@/lib/services/course-recruit.service';
import { getRecruitmentDemand } from '@/lib/services/course-notify.service';
import { COURSE_RECRUIT_COOLDOWN_DAYS } from '@/shared/config/availability';
import { createCourse, createTutorWithAvailability, createUser, offerCourse } from './helpers/factory';

jest.mock('@/lib/services/email.service');

const DAY = 24 * 60 * 60 * 1000;
const INVITE = 'course_recruit_invite';

/** A course in the same career as `course`. */
function siblingOf(course) {
  const tag = randomUUID().slice(0, 6).toUpperCase();
  return prisma.course.create({
    data: { name: 'Int sibling', code: `S${tag}9999`, basePrice: 40000, complexity: 'Foundational', careerId: course.careerId },
  });
}

/** An approved tutor (no schedule) with `careerId` as their own major. */
async function tutor(name, { careerId = null, isActive = true } = {}) {
  const user = await createUser({ isTutorApproved: true, name });
  return prisma.user.update({ where: { id: user.id }, data: { careerId, isActive } });
}

async function otherCareer() {
  const tag = randomUUID().slice(0, 8).toUpperCase();
  return prisma.career.create({ data: { code: `O${tag}`, name: 'Otra' } });
}

async function waitFor(course) {
  const student = await createUser();
  return prisma.courseNotifySubscription.create({
    data: { studentId: student.id, courseId: course.id, notificationEmail: student.email, source: 'course_card' },
  });
}

/** Everyone the rule must reach or leave out, around `course`. */
async function cast(course) {
  const sibling = await siblingOf(course);
  const other = await otherCareer();

  const ownMajor = await tutor('A own major', { careerId: course.careerId });
  const teachesSibling = await tutor('B teaches sibling', { careerId: other.id });
  await offerCourse(teachesSibling, sibling, 'Approved');
  const pausedSibling = await tutor('C paused sibling', { careerId: other.id });
  await offerCourse(pausedSibling, sibling, 'Paused');

  const pendingSibling = await tutor('D pending sibling only', { careerId: other.id });
  await offerCourse(pendingSibling, sibling, 'Pending');
  const alreadyAsked = await tutor('E already asked', { careerId: course.careerId });
  await offerCourse(alreadyAsked, course, 'Pending');
  const rejected = await tutor('F rejected', { careerId: course.careerId });
  await offerCourse(rejected, course, 'Rejected');
  const inactive = await tutor('G inactive', { careerId: course.careerId, isActive: false });
  const student = await createUser({ name: 'H student' });
  await prisma.user.update({ where: { id: student.id }, data: { careerId: course.careerId } });
  const unrelated = await tutor('I unrelated', { careerId: other.id });

  return {
    sibling,
    reached: [ownMajor, teachesSibling, pausedSibling],
    left: [pendingSibling, alreadyAsked, rejected, inactive, student, unrelated],
  };
}

let admin;

beforeAll(async () => {
  admin = await createUser({ role: 'ADMIN', name: 'Int admin' });
});

beforeEach(() => {
  jest.clearAllMocks();
  emailService.isTutorCourseRecruitConfigured.mockReturnValue(true);
  emailService.sendTutorCourseRecruit.mockResolvedValue({ success: true });
});

afterAll(async () => {
  await prisma.$disconnect();
});

const sortedIds = (list) => list.map((x) => x.id ?? x.userId).sort();

describe('who gets "request this course"', () => {
  it('reaches the major by own career or by a course already taught, and nobody else', async () => {
    const course = await createCourse();
    const { reached } = await cast(course);
    await waitFor(course);
    await waitFor(course);

    expect((await getRecruitableTutorsByCourse([course.id])).get(course.id))
      .toEqual({ recruitableTutors: 3, recruitableTomorrow: 0, lastInvitedAt: null });

    const result = await sendCourseRecruitInvites({ courseId: course.id, adminId: admin.id });

    expect(sortedIds(result.sent)).toEqual(sortedIds(reached));
    expect(result).toMatchObject({ waiting: 2, failed: [], skipped: [] });
    expect(emailService.sendTutorCourseRecruit).toHaveBeenCalledTimes(3);
    expect(emailService.sendTutorCourseRecruit).toHaveBeenCalledWith(
      expect.objectContaining({ email: reached[0].email }),
      { courseId: course.id, courseCode: course.code, courseName: course.name, waiting: 2 },
    );

    // The bell notice is the record of the invite, with the course in metadata.
    const notices = await prisma.notification.findMany({ where: { type: INVITE, metadata: { path: ['courseId'], equals: course.id } } });
    expect(sortedIds(notices.map((n) => ({ id: n.userId })))).toEqual(sortedIds(reached));
    expect(notices[0].metadata).toMatchObject({ courseCode: course.code, waiting: 2, sentById: admin.id });

    const audit = await prisma.adminAuditLog.findFirst({ where: { action: 'TUTOR_COURSE_RECRUIT', targetId: course.id } });
    expect(audit).toMatchObject({ adminId: admin.id, targetType: 'Course' });
    expect(audit.payload.sentUserIds.sort()).toEqual(sortedIds(reached));
  });

  it('keeps the margin per tutor and course: a second click writes to nobody, an old invite counts again', async () => {
    const course = await createCourse();
    const { reached } = await cast(course);
    await waitFor(course);

    await sendCourseRecruitInvites({ courseId: course.id, adminId: admin.id });
    emailService.sendTutorCourseRecruit.mockClear();

    const board = (await getRecruitableTutorsByCourse([course.id])).get(course.id);
    expect(board.recruitableTutors).toBe(0);
    expect(board.lastInvitedAt).toBeInstanceOf(Date);

    const again = await sendCourseRecruitInvites({ courseId: course.id, adminId: admin.id });
    expect(again.sent).toEqual([]);
    expect(again.skipped.map((s) => s.reason)).toEqual(['RECENTLY_INVITED', 'RECENTLY_INVITED', 'RECENTLY_INVITED']);
    expect(emailService.sendTutorCourseRecruit).not.toHaveBeenCalled();

    // One invite ages past the margin: that tutor is counted and written to again.
    const old = new Date(Date.now() - (COURSE_RECRUIT_COOLDOWN_DAYS + 1) * DAY);
    await prisma.notification.updateMany({
      where: { userId: reached[0].id, type: INVITE, metadata: { path: ['courseId'], equals: course.id } },
      data: { createdAt: old },
    });
    expect((await getRecruitableTutorsByCourse([course.id])).get(course.id).recruitableTutors).toBe(1);
    const third = await sendCourseRecruitInvites({ courseId: course.id, adminId: admin.id });
    expect(third.sent.map((s) => s.userId)).toEqual([reached[0].id]);
  });

  it('an invite for another course counts today (one a day), not since yesterday', async () => {
    const course = await createCourse();
    const { reached, sibling } = await cast(course);
    await waitFor(course);
    const other = await prisma.notification.create({
      data: { userId: reached[0].id, type: INVITE, message: 'otra', metadata: { courseId: sibling.id } },
    });
    const board = async () => (await getRecruitableTutorsByCourse([course.id])).get(course.id);

    // Invited today for the sibling: left for tomorrow, on the board and on the send.
    expect(await board()).toEqual({ recruitableTutors: 2, recruitableTomorrow: 1, lastInvitedAt: null });
    const today = await sendCourseRecruitInvites({ courseId: course.id, adminId: admin.id });
    expect(sortedIds(today.sent)).toEqual(sortedIds(reached.slice(1)));
    expect(today.skipped).toMatchObject([{ userId: reached[0].id, reason: 'DAILY_LIMIT' }]);

    // The same invite, a minute before today started.
    await prisma.notification.update({
      where: { id: other.id }, data: { createdAt: new Date(recruitDayStart().getTime() - 60_000) },
    });
    expect(await board()).toMatchObject({ recruitableTutors: 1, recruitableTomorrow: 0 });
    const next = await sendCourseRecruitInvites({ courseId: course.id, adminId: admin.id });
    expect(next.sent.map((s) => s.userId)).toEqual([reached[0].id]);
  });

  it('refuses when nobody waits or a tutor already shows, and writes to nobody', async () => {
    const empty = await createCourse();
    await cast(empty);
    await expect(sendCourseRecruitInvites({ courseId: empty.id, adminId: admin.id }))
      .rejects.toMatchObject({ code: 'NO_WAITING_STUDENTS' });

    const covered = await createCourse();
    await cast(covered);
    await waitFor(covered);
    const listed = await createTutorWithAvailability();
    await offerCourse(listed, covered);
    await expect(sendCourseRecruitInvites({ courseId: covered.id, adminId: admin.id }))
      .rejects.toMatchObject({ code: 'COURSE_HAS_TUTOR' });

    await expect(sendCourseRecruitInvites({ courseId: randomUUID(), adminId: admin.id }))
      .rejects.toMatchObject({ code: 'COURSE_NOT_FOUND' });

    expect(emailService.sendTutorCourseRecruit).not.toHaveBeenCalled();
  });

  it('feeds the recruitment board with the count for courses without a visible tutor', async () => {
    const course = await createCourse();
    await cast(course);
    await waitFor(course);

    const row = (await getRecruitmentDemand()).find((r) => r.courseId === course.id);

    expect(row).toMatchObject({ needsTutor: true, waiting: 1, recruitableTutors: 3, recruitableTomorrow: 0, lastInvitedAt: null });
  });
});
