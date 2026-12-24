/**
 * First steps of a tutor against a real Postgres (plan F9.4): the facts come
 * from a Prisma `select` with nested `where`s, which mocks cannot check.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import { checkOnboardingItem, getTutorOnboarding } from '@/lib/services/tutor-onboarding.service';
import { createCourse, createUser, offerCourse } from './helpers/factory';

const missing = async (id) => (await getTutorOnboarding(id)).steps.filter((s) => !s.done).map((s) => s.id);
const time = (hhmm) => new Date(`1970-01-01T${hhmm}:00.000Z`);
const addBlock = (userId, data) => prisma.availability.create({
  data: { id: randomUUID(), userId, dayOfWeek: 1, startTime: time('09:00'), endTime: time('12:00'), ...data },
});

afterAll(async () => {
  await prisma.$disconnect();
});

it('each step is checked off when its data is saved', async () => {
  const tutor = await createUser({ isTutorApproved: true, profilePictureUrl: null });
  await prisma.tutorProfile.updateMany({ where: { userId: tutor.id }, data: { bio: null, llave: null } });
  expect(await missing(tutor.id)).toEqual([
    'howToUse', 'principles', 'rules', 'courses', 'calendar', 'availability', 'photo', 'bio', 'payoutKey',
  ]);
  for (const item of ['howToUse', 'principles', 'rules']) await checkOnboardingItem(tutor.id, item);
  expect(await missing(tutor.id)).toEqual(['courses', 'calendar', 'availability', 'photo', 'bio', 'payoutKey']);

  const [rejected, requested] = await Promise.all([createCourse(), createCourse()]);
  await offerCourse(tutor, rejected, 'Rejected');
  expect(await missing(tutor.id)).toContain('courses');
  await offerCourse(tutor, requested, 'Pending');
  expect(await missing(tutor.id)).not.toContain('courses');

  await addBlock(tutor.id, { recurring: false, specificDate: new Date('2020-01-06') });
  expect(await missing(tutor.id)).toContain('availability');
  await addBlock(tutor.id, { recurring: true });
  expect(await missing(tutor.id)).toEqual(['photo', 'bio', 'payoutKey']); // by hand: no calendar needed

  await prisma.googleCalendarCredential.create({ data: { userId: tutor.id, refreshTokenEncrypted: 'x' } });
  await prisma.user.update({ where: { id: tutor.id }, data: { profilePictureUrl: 'https://s3/foto.png' } });
  await prisma.tutorProfile.update({ where: { userId: tutor.id }, data: { bio: 'Hola', llave: '@ana' } });
  expect(await missing(tutor.id)).toEqual([]);

  await prisma.googleCalendarCredential.update({ where: { userId: tutor.id }, data: { revokedAt: new Date() } });
  expect(await missing(tutor.id)).toEqual([]);
  await prisma.availability.updateMany({ where: { userId: tutor.id }, data: { source: 'calendar_sync' } });
  expect(await getTutorOnboarding(tutor.id)).toMatchObject({ calendarNeedsReconnect: true });
  expect(await missing(tutor.id)).toEqual(['calendar']);
});
