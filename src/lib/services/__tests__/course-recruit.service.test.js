/**
 * @jest-environment node
 *
 * course-recruit.service.sendCourseRecruitInvites — aviso "pide esta materia"
 * a los tutores de la carrera (plan F9.2).
 */

jest.mock('@/lib/repositories/course-notify.repository', () => ({
  countPendingByCourse: jest.fn(),
  findRecruitCandidates: jest.fn(),
  countRecruitableTutorsByCourse: jest.fn(),
}));

jest.mock('@/lib/repositories/academic.repository', () => ({
  findCourseById: jest.fn(),
}));

jest.mock('@/lib/services/admin-audit.service', () => ({
  ADMIN_ACTIONS: { TUTOR_COURSE_RECRUIT: 'TUTOR_COURSE_RECRUIT' },
  logAction: jest.fn(),
}));

jest.mock('@/lib/services/email.service', () => ({
  isTutorCourseRecruitConfigured: jest.fn(),
  sendTutorCourseRecruit: jest.fn(),
}));

jest.mock('@/lib/services/notification.service', () => ({
  COURSE_RECRUIT_TYPE: 'course_recruit_invite',
  notifyCourseRecruit: jest.fn(),
}));

jest.mock('@/lib/services/tutor-listing.service', () => ({
  countListedTutorsForCourses: jest.fn(),
}));

const notifyRepo = require('@/lib/repositories/course-notify.repository');
const academicRepo = require('@/lib/repositories/academic.repository');
const auditService = require('@/lib/services/admin-audit.service');
const emailService = require('@/lib/services/email.service');
const notificationService = require('@/lib/services/notification.service');
const listing = require('@/lib/services/tutor-listing.service');
const {
  sendCourseRecruitInvites,
  getRecruitableTutorsByCourse,
  recruitCooldownSince,
  recruitDayStart,
} = require('@/lib/services/course-recruit.service');
const { COURSE_RECRUIT_COOLDOWN_DAYS } = require('@/shared/config/availability');

const COURSE = { id: 'c1', code: 'MATE1214', name: 'Cálculo Integral', careerId: 'k-mate' };
const T1 = { id: 't1', email: 't1@uniandes.edu.co', name: 'Tutor Uno', lastInvitedAt: null };
const T2 = { id: 't2', email: 't2@uniandes.edu.co', name: 'Tutor Dos', lastInvitedAt: null };
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  jest.clearAllMocks();
  emailService.isTutorCourseRecruitConfigured.mockReturnValue(true);
  emailService.sendTutorCourseRecruit.mockResolvedValue({ success: true });
  notificationService.notifyCourseRecruit.mockResolvedValue({ id: 'n1' });
  academicRepo.findCourseById.mockResolvedValue(COURSE);
  notifyRepo.countPendingByCourse.mockResolvedValue(3);
  listing.countListedTutorsForCourses.mockResolvedValue(new Map());
  notifyRepo.findRecruitCandidates.mockResolvedValue([T1, T2]);
});

describe('sendCourseRecruitInvites', () => {
  it('throws EMAIL_TEMPLATE_NOT_CONFIGURED before reading anything while the template id is null', async () => {
    emailService.isTutorCourseRecruitConfigured.mockReturnValue(false);

    await expect(sendCourseRecruitInvites({ courseId: 'c1', adminId: 'a1' }))
      .rejects.toMatchObject({ code: 'EMAIL_TEMPLATE_NOT_CONFIGURED' });

    expect(academicRepo.findCourseById).not.toHaveBeenCalled();
    expect(emailService.sendTutorCourseRecruit).not.toHaveBeenCalled();
  });

  it('emails every candidate, then creates the bell notification, and audits the course', async () => {
    const result = await sendCourseRecruitInvites({ courseId: 'c1', adminId: 'a1', request: 'req' });

    expect(notifyRepo.findRecruitCandidates).toHaveBeenCalledWith('c1', 'course_recruit_invite');
    const courseInfo = { courseId: 'c1', courseCode: 'MATE1214', courseName: 'Cálculo Integral', waiting: 3 };
    expect(emailService.sendTutorCourseRecruit).toHaveBeenCalledWith({ email: T1.email, name: T1.name }, courseInfo);
    expect(notificationService.notifyCourseRecruit).toHaveBeenCalledWith('t1', { ...courseInfo, sentById: 'a1', email: T1.email });
    expect(notificationService.notifyCourseRecruit).toHaveBeenCalledTimes(2);

    expect(result).toEqual({
      course: { id: 'c1', code: 'MATE1214', name: 'Cálculo Integral' },
      waiting: 3,
      sent: [{ userId: 't1', email: T1.email }, { userId: 't2', email: T2.email }],
      failed: [],
      skipped: [],
    });

    expect(auditService.logAction).toHaveBeenCalledWith({
      adminId: 'a1',
      action: 'TUTOR_COURSE_RECRUIT',
      targetType: 'Course',
      targetId: 'c1',
      payload: { courseCode: 'MATE1214', waiting: 3, sentUserIds: ['t1', 't2'], failedUserIds: [], skippedCount: 0 },
      request: 'req',
    });
  });

  it('skips tutors invited to the same course inside the margin, but not older invites', async () => {
    const recent = new Date(Date.now() - DAY);
    const old = new Date(Date.now() - (COURSE_RECRUIT_COOLDOWN_DAYS + 1) * DAY);
    notifyRepo.findRecruitCandidates.mockResolvedValue([
      { ...T1, lastInvitedAt: recent },
      { ...T2, lastInvitedAt: old },
    ]);

    const result = await sendCourseRecruitInvites({ courseId: 'c1', adminId: 'a1' });

    expect(result.sent).toEqual([{ userId: 't2', email: T2.email }]);
    expect(result.skipped).toEqual([
      { userId: 't1', email: T1.email, reason: 'RECENTLY_INVITED', lastInvitedAt: recent },
    ]);
    expect(emailService.sendTutorCourseRecruit).toHaveBeenCalledTimes(1);
  });

  it('writes to a tutor at most once a day, whatever the course', async () => {
    const dayStart = recruitDayStart().getTime();
    notifyRepo.findRecruitCandidates.mockResolvedValue([
      { ...T1, lastAnyInviteAt: new Date(dayStart) },
      { ...T2, lastAnyInviteAt: new Date(dayStart - 1) },
    ]);

    const result = await sendCourseRecruitInvites({ courseId: 'c1', adminId: 'a1' });

    expect(result.sent).toEqual([{ userId: 't2', email: T2.email }]);
    expect(result.skipped).toEqual([{ userId: 't1', email: T1.email, reason: 'DAILY_LIMIT', lastInvitedAt: null }]);
    expect(emailService.sendTutorCourseRecruit).toHaveBeenCalledTimes(1);
  });

  it('reports a bounced email as failed, without the notification, and keeps sending the rest', async () => {
    emailService.sendTutorCourseRecruit.mockImplementation(async (to) => {
      if (to.email === T1.email) throw new Error('Brevo 400');
      return { success: true };
    });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const result = await sendCourseRecruitInvites({ courseId: 'c1', adminId: 'a1' });
    spy.mockRestore();

    expect(result.failed).toEqual([{ userId: 't1', email: T1.email, reason: 'SEND_FAILED' }]);
    expect(result.sent).toEqual([{ userId: 't2', email: T2.email }]);
    expect(notificationService.notifyCourseRecruit).toHaveBeenCalledTimes(1);
    expect(notificationService.notifyCourseRecruit).toHaveBeenCalledWith('t2', expect.any(Object));
    expect(auditService.logAction).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({ sentUserIds: ['t2'], failedUserIds: ['t1'] }),
    }));
  });

  it('sends nothing and logs nothing when no tutor of the major can request it', async () => {
    notifyRepo.findRecruitCandidates.mockResolvedValue([]);

    const result = await sendCourseRecruitInvites({ courseId: 'c1', adminId: 'a1' });

    expect(result).toMatchObject({ waiting: 3, sent: [], failed: [], skipped: [] });
    expect(auditService.logAction).not.toHaveBeenCalled();
  });

  it.each([
    ['COURSE_NOT_FOUND', () => academicRepo.findCourseById.mockResolvedValue(null)],
    ['NO_WAITING_STUDENTS', () => notifyRepo.countPendingByCourse.mockResolvedValue(0)],
    ['COURSE_HAS_TUTOR', () => listing.countListedTutorsForCourses.mockResolvedValue(new Map([['c1', 1]]))],
  ])('refuses with %s and writes to nobody', async (code, arrange) => {
    arrange();

    await expect(sendCourseRecruitInvites({ courseId: 'c1', adminId: 'a1' }))
      .rejects.toMatchObject({ code });

    expect(notifyRepo.findRecruitCandidates).not.toHaveBeenCalled();
    expect(emailService.sendTutorCourseRecruit).not.toHaveBeenCalled();
    expect(auditService.logAction).not.toHaveBeenCalled();
  });
});

describe('getRecruitableTutorsByCourse', () => {
  it('counts against the invite type and the cooldown window', async () => {
    notifyRepo.countRecruitableTutorsByCourse.mockResolvedValue(new Map());
    const before = Date.now();

    await getRecruitableTutorsByCourse(['c1']);

    const [, opts] = notifyRepo.countRecruitableTutorsByCourse.mock.calls[0];
    expect(opts.inviteType).toBe('course_recruit_invite');
    const expected = before - COURSE_RECRUIT_COOLDOWN_DAYS * DAY;
    expect(Math.abs(opts.since.getTime() - expected)).toBeLessThan(5000);
    expect(opts.dayStart).toEqual(recruitDayStart());
  });

  it('the day of the limit starts at midnight in Bogotá', () => {
    expect(recruitDayStart(new Date('2026-12-23T04:59:00Z')).toISOString()).toBe('2026-12-22T05:00:00.000Z');
    expect(recruitDayStart(new Date('2026-12-23T05:00:00Z')).toISOString()).toBe('2026-12-23T05:00:00.000Z');
  });

  it('recruitCooldownSince goes back exactly the configured days', () => {
    const now = Date.UTC(2026, 11, 22, 12);
    expect(recruitCooldownSince(now).getTime()).toBe(now - COURSE_RECRUIT_COOLDOWN_DAYS * DAY);
  });
});
