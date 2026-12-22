/**
 * Hours packages (plan F5) against a real Postgres: the tier each one stores,
 * what its sessions leave to the tutor, and a tutor who does not agree with
 * the discount.
 */
import prisma from '@/lib/prisma';
import { findOfferingTutorsForCourse } from '@/lib/repositories/academic.repository';
import { upsertSchedule } from '@/lib/repositories/availability.repository';
import { createManualSession } from '@/lib/services/manual-session.service';
import { closePackage } from '@/lib/services/session-package.service';
import { createCourse, createTutor, createUser, offerCourse } from './helpers/factory';

jest.mock('@/lib/services/calico-calendar.service', () => ({
  createTutoringSessionEvent: jest.fn().mockResolvedValue({ success: true, eventId: 'evt', meetLink: 'https://meet.google.com/abc' }),
}));
jest.mock('@/lib/services/email.service');

const HOUR = 3_600_000;
const tutors = [];
let admin;

beforeAll(async () => { admin = await createUser({ role: 'ADMIN', name: 'Int admin' }); });
afterAll(async () => {
  const mine = { where: { tutorId: { in: tutors } } };
  await prisma.payment.deleteMany(mine);
  await prisma.session.deleteMany(mine);
  await prisma.sessionPackage.deleteMany(mine);
  await prisma.$disconnect();
});

async function setup() {
  const [tutor, student, course] = await Promise.all([createTutor(), createUser(), createCourse({ basePrice: 45000 })]);
  await offerCourse(tutor, course);
  tutors.push(tutor.id);
  let slot = 0;
  /** One more hour with this tutor, at a time already agreed. */
  const book = (extra) => createManualSession({
    adminId: admin.id, tutorId: tutor.id, courseId: course.id,
    student: { email: student.email, phone: '+57 300 123 4567' },
    startTimestamp: new Date(Date.UTC(2031, 0, 1, 12) + (slot += 2) * HOUR).toISOString(),
    durationMinutes: 60, exceptionalSlot: true, ...extra,
  });
  const packages = () => prisma.sessionPackage.findMany({ where: { tutorId: tutor.id } });
  const payments = async () => (await prisma.payment.findMany({ where: { tutorId: tutor.id }, orderBy: { createdAt: 'asc' } }))
    .map((p) => [Number(p.amount), Number(p.tutorPayoutBase), Number(p.tutorPayoutAmount)]);
  return { tutor, student, course, book, packages, payments };
}

it.each([
  // hours, discount, tutor's part of it, student pays, tutor's base, tutor gets
  [5, 10, 100, 40500, 40500, 32400],
  [6, 15, 100, 38250, 38250, 30600],
  [8, 15, 100, 38250, 38250, 30600],
  [11, 15, 100, 38250, 38250, 30600],
  [12, 20, 75, 36000, 38250, 30600],
])('%i h: %i %% off, %i %% of it from the tutor', async (hours, percent, share, pays, base, owed) => {
  const ctx = await setup();
  await ctx.book({ newPackageHours: hours });
  const [pkg] = await ctx.packages();
  expect([Number(pkg.discountPercent), Number(pkg.tutorSharePercent)]).toEqual([percent, share]);
  expect(await ctx.payments()).toEqual([[pays, base, owed]]);
});

it('a package from before 2027-1 keeps its own split, and closes with nothing to return', async () => {
  const ctx = await setup();
  const old = await prisma.sessionPackage.create({ data: {
    studentId: ctx.student.id, tutorId: ctx.tutor.id, courseId: ctx.course.id,
    committedMinutes: 360, discountPercent: 15, tutorSharePercent: 50,
  } });
  for (let i = 0; i < 6; i += 1) await ctx.book({ packageId: old.id });
  expect(new Set((await ctx.payments()).map(String))).toEqual(new Set(['38250,41625,33300']));
  await expect(closePackage({ adminId: admin.id, id: old.id })).resolves.toMatchObject({ settlementAmount: 0, usedHours: 6 });
});

it('a tutor who does not agree gets no new packages and finishes the ones they have', async () => {
  const ctx = await setup();
  await ctx.book({ newPackageHours: 3 });
  const [pkg] = await ctx.packages();
  const flag = async () => (await findOfferingTutorsForCourse(ctx.course.id)).find((t) => t.id === ctx.tutor.id).acceptsPackages;
  expect(await flag()).toBe(true);

  await upsertSchedule(ctx.tutor.id, { acceptsPackages: false });
  expect(await flag()).toBe(false);
  await expect(ctx.book({ newPackageHours: 9 })).rejects.toMatchObject({ code: 'PACKAGE_TUTOR_DECLINED' });
  expect(await ctx.packages()).toHaveLength(1);

  await ctx.book({ packageId: pkg.id });
  await ctx.book({}); // without a package, as always
  expect(await ctx.payments()).toEqual([[40500, 40500, 32400], [40500, 40500, 32400], [45000, 45000, 36000]]);

  // Saving another preference does not turn packages on again.
  await upsertSchedule(ctx.tutor.id, { maxHoursPerDay: 4 });
  expect(await flag()).toBe(false);
});

it('a tutor who never saved preferences agrees', async () => {
  const ctx = await setup();
  await prisma.schedule.deleteMany({ where: { userId: ctx.tutor.id } });
  await expect(ctx.book({ newPackageHours: 3 })).resolves.toBeTruthy();
});
