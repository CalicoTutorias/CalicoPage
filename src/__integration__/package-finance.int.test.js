/**
 * The money of prepaid packages (plan F5-B, B6) on a real Postgres: what
 * Dinero, Devoluciones, the tutor's payouts and Métricas read of a package that
 * is bought, used, canceled, refunded and closed.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import { fulfilPaidPackage } from '@/lib/services/package-checkout.service';
import { bookWithPackage } from '@/lib/services/package-booking.service';
import { cancel } from '@/lib/services/session-cancellation.service';
import { refundByCalico, refundByStudent } from '@/lib/services/package-lifecycle.service';
import { listSessionRefunds, refundPackagePayment } from '@/lib/services/finance-ledger.service';
import * as finance from '@/lib/repositories/finance.repository';
import { aggregatePendingByTutor, findPayments } from '@/lib/repositories/payouts.repository';
import { periodRanking } from '@/lib/repositories/admin-metrics.repository';
import { courseProfitability } from '@/lib/repositories/admin-growth.repository';
import { financialStats } from '@/lib/repositories/admin-users.repository';
import { wompiFee } from '@/shared/payments/fees';
import { prepaidPurchase } from '@/shared/payments/prepaid-package';
import { createCourse, createTutorWithAvailability, createUser, offerCourse, slotAt, tutorConfirms } from './helpers/factory';

jest.mock('@vercel/functions', () => ({ ...jest.requireActual('@vercel/functions'), waitUntil: (p) => void Promise.resolve(p).catch(() => {}) }));
jest.mock('@/lib/services/calico-calendar.service', () => ({
  createTutoringSessionEvent: jest.fn().mockResolvedValue({ success: true, eventId: 'evt', meetLink: 'https://meet.google.com/abc' }),
  cancelTutoringSessionEvent: jest.fn().mockResolvedValue({}),
}));
jest.mock('@/lib/services/email.service');
jest.mock('@/lib/s3', () => ({
  ...jest.requireActual('@/lib/s3'),
  headObject: jest.fn().mockResolvedValue({ contentType: 'image/png', contentLength: 1000 }), setObjectTags: jest.fn(),
}));

const HOUR = 3_600_000;
const PROOF = 'finance-proofs/2026-12/0123456789abcdef01234567.png';
const tutors = [];
let admin;
let account;
const range = () => ({ from: new Date(Date.now() - 6 * HOUR), to: new Date(Date.now() + HOUR) });

beforeAll(async () => {
  admin = await createUser({ role: 'ADMIN' });
  account = await prisma.financeAccount.create({ data: { name: `Int ${randomUUID()}`, type: 'BANK' } });
  jest.requireMock('@/lib/services/email.service').sendSessionConfirmedEmail.mockResolvedValue({ success: true });
});
afterAll(async () => {
  const mine = { where: { tutorId: { in: tutors } } };
  await prisma.payment.deleteMany(mine);
  await prisma.session.deleteMany(mine);
  await prisma.sessionPackage.deleteMany(mine);
  await prisma.financeAccount.delete({ where: { id: account.id } });
  await prisma.$disconnect();
});

/** 8 h at 45,000 (306,000; 38,250 an hour, 30,600 of them the tutor's). */
async function setup(hours = 8) {
  const [tutor, student, course] = await Promise.all([createTutorWithAvailability(), createUser(), createCourse({ basePrice: 45000 })]);
  await offerCourse(tutor, course);
  tutors.push(tutor.id);
  const buy = prepaidPurchase({ pricePerHour: 45000, hours });
  const reference = `PKG-int-${randomUUID()}`;
  const stored = await prisma.paymentIntent.create({ data: { reference, kind: 'package', metadata: {
    kind: 'package', studentId: student.id, tutorId: tutor.id, courseId: course.id, committedMinutes: buy.committedMinutes,
    pricePerHour: '45000', discountPercent: buy.discountPercent, tutorSharePercent: buy.tutorSharePercent,
    originalAmount: String(buy.originalAmount), discountAmount: String(buy.discountAmount), termsAcceptedAt: new Date().toISOString(),
  } } });
  const { package: pkg } = await fulfilPaidPackage({ id: `int-tx-${randomUUID()}`, reference, amount_in_cents: buy.amount * 100 }, stored, new Date());
  const book = async (day) => {
    const { startTimestamp } = slotAt({ daysFromToday: day, time: '10:00' });
    const { session } = await bookWithPackage({
      packageId: pkg.id, studentId: student.id, startTimestamp, topicsToReview: 'Árboles',
      endTimestamp: new Date(new Date(startTimestamp).getTime() + HOUR),
    });
    return tutorConfirms(session);
  };
  const startsIn = (session, minutes) => prisma.session.update({
    where: { id: session.id },
    data: { startTimestamp: new Date(Date.now() + minutes * 60_000), endTimestamp: new Date(Date.now() + minutes * 60_000 + HOUR) },
  });
  return { tutor, student, course, pkg, book, startsIn };
}

/** One of each: given, lost in the last hour, canceled in time and still to come. */
async function used(ctx) {
  const [given, late, early, toCome] = [await ctx.book(3), await ctx.book(4), await ctx.book(5), await ctx.book(6)];
  await ctx.startsIn(late, 30);
  await cancel({ sessionId: late.id, userId: ctx.student.id, reason: 'x' });
  await cancel({ sessionId: early.id, userId: ctx.student.id, reason: 'x' });
  await ctx.startsIn(given, -180);
  return { given, late, early, toCome };
}

const share = wompiFee(306_000) / 8;
const queueOf = async (pkg) => {
  const { pending, refunded } = await listSessionRefunds();
  const mine = (r) => r.packageId === pkg.id;
  return { pending: pending.find(mine), refunded: refunded.find(mine) };
};

it('the purchase is one charge; its sessions bring none and carry their part of the fee', async () => {
  const before = { held: await finance.heldSessionPayments(range()), canceled: await finance.canceledSessionPayments(range()), open: await finance.packagesNotGiven() };
  const ctx = await setup();
  await used(ctx);

  const source = (await finance.packagePaymentSources(new Date(Date.now() - HOUR))).find((p) => p.id === ctx.pkg.id);
  expect(source).toMatchObject({ amount: 306_000, tutorId: ctx.tutor.id, excluded: false, refundStatus: 'None' });
  const sessions = (await finance.sessionPaymentSources(new Date(Date.now() - HOUR))).filter((p) => p.tutorId === ctx.tutor.id);
  expect(sessions.map((p) => p.fromPackage)).toEqual([true, true, true, true]);

  const held = await finance.heldSessionPayments(range());
  expect(held).toHaveLength(before.held.length + 1);
  expect(held.filter((p) => p.wompiFee && Math.abs(p.wompiFee - share) < 0.01)).not.toHaveLength(0);
  // Only the one lost in the last hour: the other went back to the package.
  const canceled = await finance.canceledSessionPayments(range());
  expect(canceled).toHaveLength(before.canceled.length + 1);
  expect(canceled).toContainEqual({ amount: 38_250, viaWompi: false, wompiFee: expect.closeTo(share, 4), refund: 0, tutor: 30_600 });

  // 8 h − 1 given − 1 lost; of the 6 left one is booked, so its tutor share is on its payment.
  const open = await finance.packagesNotGiven();
  expect(open).toHaveLength(before.open.length + 1);
  expect(open).toContainEqual({ amount: 229_500, minutes: 360, tutorAmount: 153_000 });
  expect((await finance.sessionRefundQueue({ limit: 500 })).pending.filter((p) => p.tutor.id === ctx.tutor.id)).toEqual([]);
});

it('the tutor is paid per hour, and Métricas and the student count the purchase once', async () => {
  const ctx = await setup();
  await used(ctx);

  const digest = (await aggregatePendingByTutor()).find((g) => g.tutor.id === ctx.tutor.id);
  expect(digest).toMatchObject({ totalTutorOwed: 61_200, wompiGross: 76_500, typeCounts: { wompi: 0, manual: 0, package: 2, courtesy: 0 } });
  expect(digest.wompiCount).toBeCloseTo(0.25, 8);
  expect((await findPayments({ type: 'package', limit: 100 })).items.filter((p) => p.tutor.id === ctx.tutor.id)).toHaveLength(2);

  const [ranked] = (await periodRanking({ ...range(), by: 'tutor', limit: 5000 })).filter((t) => t.id === ctx.tutor.id);
  expect(ranked).toMatchObject({ sessions: 1, gross: 38_250, wompiGross: 38_250 });
  expect(ranked.wompiCount).toBeCloseTo(0.125, 8);

  // Without the canceled one whose hours returned: given, lost and still to come.
  const course = (await courseProfitability({ days: 1 })).find((c) => c.id === ctx.course.id);
  expect(course).toMatchObject({ paymentsCount: 3, gross: 114_750 });
  expect(course.wompiCount).toBeCloseTo(3 / 8, 8);

  expect(await financialStats(ctx.student.id)).toMatchObject({ spentGross: 306_000, spentDiscount: 54_000, spentPayments: 1 });
});

it('given back in the first days: all of it waits in Devoluciones and Calico pays the Wompi fee', async () => {
  const ctx = await setup();
  await refundByStudent({ packageId: ctx.pkg.id, studentId: ctx.student.id, refundMethod: 'nequi', refundMethodDetails: '300 000 0000' });
  expect(await finance.closedPackages(range())).toContainEqual({ unused: 306_000, kept: 0, wompiFee: expect.closeTo(wompiFee(306_000), 4) });
  expect((await queueOf(ctx.pkg)).pending).toMatchObject({ refundDue: 306_000, refundMax: 306_000, refundPercent: 100 });
});

it('nobody used it: later, 95 % waits in Devoluciones and Calico keeps the rest the day it is closed', async () => {
  const ctx = await setup();
  await prisma.sessionPackage.update({ where: { id: ctx.pkg.id }, data: { paidAt: new Date(Date.now() - 20 * 86_400_000) } });
  const before = await finance.pendingPackageRefunds();
  await refundByStudent({ packageId: ctx.pkg.id, studentId: ctx.student.id, refundMethod: 'nequi', refundMethodDetails: '300 000 0000' });

  expect(await finance.pendingPackageRefunds()).toBe(before + 290_700);
  expect(await finance.closedPackages(range())).toContainEqual({ unused: 306_000, kept: 15_300, wompiFee: expect.closeTo(wompiFee(306_000), 4) });
  expect((await queueOf(ctx.pkg)).pending).toMatchObject({
    amount: 306_000, refundDue: 290_700, refundMax: 306_000, refundPercent: 95,
    package: { hours: 8, refundMethod: 'nequi', refundMethodDetails: '300 000 0000' },
  });

  // Two admins at once: one records it.
  const send = () => refundPackagePayment({ adminId: admin.id, packageId: ctx.pkg.id, reason: 'no lo usó', accountId: account.id, proofS3Key: PROOF });
  const results = await Promise.allSettled([send(), send()]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await finance.pendingPackageRefunds()).toBe(before);
  const { pending, refunded } = await queueOf(ctx.pkg);
  expect([pending, refunded.refundAmount, refunded.refundReason]).toEqual([undefined, 290_700, 'no lo usó']);
  const row = await prisma.sessionPackage.findUnique({ where: { id: ctx.pkg.id } });
  expect(row).toMatchObject({ refundStatus: 'Refunded', refundedById: admin.id, refundAccountId: account.id, refundProofS3Key: PROOF });
});

it('the tutor cannot go on: the unused hours go back whole, never more than that', async () => {
  const ctx = await setup();
  const { toCome } = await used(ctx);
  await cancel({ sessionId: toCome.id, userId: ctx.tutor.id, reason: 'x' });
  await prisma.session.updateMany({ where: { tutorId: ctx.tutor.id, status: 'Accepted' }, data: { status: 'Completed' } });
  await refundByCalico({ packageId: ctx.pkg.id, adminId: admin.id, reason: 'El tutor se fue' });

  expect((await queueOf(ctx.pkg)).pending).toMatchObject({ refundDue: 229_500, refundMax: 229_500, refundPercent: 100, refundReason: 'El tutor se fue', package: { hours: 8, unusedHours: 6 } });
  expect(await finance.closedPackages(range())).toContainEqual({ unused: 229_500, kept: 0, wompiFee: expect.closeTo(share * 6, 4) });
  await expect(refundPackagePayment({ adminId: admin.id, packageId: ctx.pkg.id, reason: 'x', amount: 230_000 }))
    .rejects.toMatchObject({ rule: 'AMOUNT_OVER_CHARGE' });
});
