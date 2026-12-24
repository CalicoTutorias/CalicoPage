/**
 * Semester restart against a real Postgres (plan F9.8): what it deletes, what it
 * leaves alone, and when each tutor shows up again.
 */
import prisma from '@/lib/prisma';
import { restartSemester, getSemesterStatus } from '@/lib/services/semester-restart.service';
import { checkOnboardingItem } from '@/lib/services/tutor-onboarding.service';
import { getAvailabilityStatusForTutor } from '@/lib/services/tutor-availability-status.service';
import { getListedTutorIds } from '@/lib/services/tutor-listing.service';
import { createCourse, createSession, createTutor, createUser, offerCourse } from './helpers/factory';

const time = (hhmm) => new Date(`1970-01-01T${hhmm}:00.000Z`);
const publish = (userId) => prisma.availability.createMany({
  data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ userId, dayOfWeek, startTime: time('08:00'), endTime: time('12:00') })),
});
const isListed = async (id) => (await getListedTutorIds([id])).has(id);
const reasons = async (id) => (await getAvailabilityStatusForTutor(id)).hiddenReasons;
const pendingOf = async (id) => (await getSemesterStatus()).pending.find((t) => t.id === id)?.missing ?? [];

const quiet = () => jest.spyOn(console, 'error').mockImplementation(() => {});
const clear = () => prisma.semesterRestart.deleteMany();

beforeEach(clear);
// A restart left behind would hide every tutor of the next suites.
afterAll(async () => {
  await clear();
  await prisma.$disconnect();
});

it('deletes every schedule with a copy, and keeps sessions, courses, prices and preferences', async () => {
  const [admin, tutor, suspended, student, course] = await Promise.all([
    createUser({ role: 'ADMIN' }), createTutor({ schedule: { maxGroupSize: 3, calendarSyncMode: 'busy' } }),
    createTutor(), createUser(), createCourse(),
  ]);
  await prisma.user.update({ where: { id: suspended.id }, data: { isActive: false } });
  await offerCourse(tutor, course);
  await prisma.tutorCourse.updateMany({ where: { tutorId: tutor.id }, data: { pricePerHour: 42000 } });
  await prisma.googleCalendarCredential.create({ data: { userId: tutor.id, refreshTokenEncrypted: 'x' } });
  const session = await createSession({ tutor, student, course, start: new Date(Date.now() + 5 * 86_400_000) });
  await Promise.all([publish(tutor.id), publish(suspended.id)]);

  const { blockCount } = await restartSemester({ adminId: admin.id });

  expect(blockCount).toBeGreaterThanOrEqual(14);
  expect(await prisma.availability.count({ where: { userId: { in: [tutor.id, suspended.id] } } })).toBe(0);
  const saved = await prisma.semesterRestart.findFirst();
  expect(saved).toMatchObject({ createdById: admin.id, blockCount });
  expect(saved.backup).toHaveLength(blockCount);
  expect(saved.backup.filter((b) => b.userId === tutor.id)).toHaveLength(7);

  expect((await prisma.session.findUnique({ where: { id: session.id } })).status).toBe('Accepted');
  expect(Number((await prisma.tutorCourse.findFirst({ where: { tutorId: tutor.id } })).pricePerHour)).toBe(42000);
  expect(await prisma.schedule.findUnique({ where: { userId: tutor.id } })).toMatchObject({ maxGroupSize: 3, calendarSyncMode: 'busy' });
  expect(await prisma.googleCalendarCredential.count({ where: { userId: tutor.id } })).toBe(1);

  const notified = (userId) => prisma.notification.count({ where: { userId, type: 'semester_restart' } });
  expect(await notified(tutor.id)).toBe(1);
  expect(await notified(suspended.id)).toBe(0);
  expect(await prisma.adminAuditLog.count({ where: { action: 'SEMESTER_RESTART', adminId: admin.id } })).toBe(1);
});

it('until the first restart nobody is hidden for the videos', async () => {
  const tutor = await createTutor();
  await publish(tutor.id);
  expect(await isListed(tutor.id)).toBe(true);
});

it('the tutor shows up again only with the schedule, the videos and the rules', async () => {
  const [admin, tutor] = await Promise.all([createUser({ role: 'ADMIN' }), createTutor()]);
  await publish(tutor.id);
  for (const item of ['howToUse', 'principles', 'rules']) await checkOnboardingItem(tutor.id, item);
  expect(await isListed(tutor.id)).toBe(true);

  await restartSemester({ adminId: admin.id });
  expect(await reasons(tutor.id)).toEqual(['onboarding', 'availability']);
  expect(await pendingOf(tutor.id)).toEqual(expect.arrayContaining(['howToUse', 'principles', 'rules', 'availability']));

  await publish(tutor.id);
  expect(await reasons(tutor.id)).toEqual(['onboarding']);
  await checkOnboardingItem(tutor.id, 'howToUse');
  await checkOnboardingItem(tutor.id, 'principles');
  expect(await isListed(tutor.id)).toBe(false);
  await checkOnboardingItem(tutor.id, 'rules');
  expect(await isListed(tutor.id)).toBe(true);
});

it('two admins at once restart it once, and again only after an hour', async () => {
  const log = quiet();
  const [a, b, tutor] = await Promise.all([createUser({ role: 'ADMIN' }), createUser({ role: 'ADMIN' }), createTutor()]);
  const results = await Promise.allSettled([restartSemester({ adminId: a.id }), restartSemester({ adminId: b.id })]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((r) => r.status === 'rejected').reason.code).toBe('RESTARTED_RECENTLY');

  await publish(tutor.id);
  await expect(restartSemester({ adminId: a.id })).rejects.toMatchObject({ code: 'RESTARTED_RECENTLY' });
  expect(await prisma.availability.count({ where: { userId: tutor.id } })).toBe(7);

  await prisma.semesterRestart.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } });
  await restartSemester({ adminId: a.id });
  expect(await prisma.availability.count({ where: { userId: tutor.id } })).toBe(0);
  log.mockRestore();
});
