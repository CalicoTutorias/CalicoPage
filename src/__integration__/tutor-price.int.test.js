/**
 * Each tutor's own price per hour (plan F3) on a real Postgres: what the tutor
 * saves is what students see and what gets charged, in every way of paying.
 * Only Vercel's waitUntil is replaced; no charge is ever sent to Wompi.
 */
import prisma from '@/lib/prisma';
import { PUT as priceRoute } from '@/app/api/tutor/courses/[courseId]/price/route';
import { GET as myCoursesRoute } from '@/app/api/tutor/courses/route';
import { GET as tutorRoute } from '@/app/api/tutors/[id]/route';
import { GET as availabilityRoute } from '@/app/api/courses/[id]/availability/route';
import { POST as createIntentRoute } from '@/app/api/payments/create-intent/route';
import { POST as couponRoute } from '@/app/api/payments/validate-coupon/route';
import { POST as packageRoute } from '@/app/api/packages/checkout/route';
import { findOfferingTutorsForCourse } from '@/lib/repositories/academic.repository';
import {
  authHeaders, createCoupon, createCourse, createTutorWithAvailability, createUser, offerCourse, resetSessionData, slotAt, storedIntent,
} from './helpers/factory';

jest.mock('@vercel/functions', () => ({ ...jest.requireActual('@vercel/functions'), waitUntil: (p) => void p }));

process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
const savedFlag = process.env.NEXT_PUBLIC_PREPAID_PACKAGES;

beforeEach(async () => {
  process.env.NEXT_PUBLIC_PREPAID_PACKAGES = 'true';
  await resetSessionData();
});
afterAll(async () => {
  if (savedFlag === undefined) delete process.env.NEXT_PUBLIC_PREPAID_PACKAGES;
  else process.env.NEXT_PUBLIC_PREPAID_PACKAGES = savedFlag;
  await prisma.$disconnect();
});

async function call(route, { method = 'GET', user, body, params = {} } = {}) {
  const res = await route(new Request('http://int.local/api', {
    method,
    headers: { 'content-type': 'application/json', ...(user ? authHeaders(user) : {}) },
    ...(body && { body: JSON.stringify(body) }),
  }), { params: Promise.resolve(params) });
  return { status: res.status, ...(await res.json()) };
}
const setPrice = (tutor, course, pricePerHour) => call(priceRoute, { method: 'PUT', user: tutor, body: { pricePerHour }, params: { courseId: course.id } });
const seenPrice = async (tutor, course) => (await call(tutorRoute, { params: { id: tutor.id } })).tutor.subjects.find((s) => s.courseId === course.id).price;
const stored = async (tutor, course) => (await prisma.tutorCourse.findUnique({ where: { tutorId_courseId: { tutorId: tutor.id, courseId: course.id } } })).pricePerHour;

async function setup() {
  const [ana, beto, student, course] = await Promise.all([
    createTutorWithAvailability(), createTutorWithAvailability(), createUser(), createCourse({ basePrice: 45000 }),
  ]);
  await Promise.all([offerCourse(ana, course), offerCourse(beto, course)]);
  return { ana, beto, student, course };
}

const booking = (tutor, course, extra = {}) => ({ tutorId: tutor.id, courseId: course.id, ...slotAt(), topicsToReview: 'x', ...extra });

it('by default everyone charges the price the course already had', async () => {
  const { ana, beto, student, course } = await setup();
  expect([await stored(ana, course), await stored(beto, course)]).toEqual([null, null]);
  expect(await seenPrice(ana, course)).toBe(45000);
  const res = await call(createIntentRoute, { method: 'POST', user: student, body: booking(ana, course) });
  expect(res).toMatchObject({ status: 200, pricing: { amount: 45000 } });
});

it('two tutors of the same course: each one shows and charges their own', async () => {
  const { ana, beto, student, course } = await setup();
  expect(await setPrice(ana, course, 50000)).toMatchObject({ status: 200, success: true });

  expect([await seenPrice(ana, course), await seenPrice(beto, course)]).toEqual([50000, 45000]);
  const joint = await call(availabilityRoute, { params: { id: course.id } });
  expect(Object.fromEntries(joint.tutors.map((t) => [t.id, t.pricePerHour]))).toEqual({ [ana.id]: 50000, [beto.id]: 45000 });
  expect(Object.fromEntries((await findOfferingTutorsForCourse(course.id)).map((t) => [t.id, t.pricePerHour]))).toEqual({ [ana.id]: 50000, [beto.id]: 45000 });

  // The amount from the browser is ignored; the tutor's 80 % comes from their price.
  const paid = await call(createIntentRoute, { method: 'POST', user: student, body: booking(ana, course, { amount: 1 }) });
  expect(paid).toMatchObject({ status: 200, pricing: { originalAmount: 50000, amount: 50000 } });
  expect(paid.intent.amountInCents).toBe(5_000_000);
  expect(Number((await storedIntent(paid.intent.reference)).metadata.originalAmount)).toBe(50000);
  const other = await call(createIntentRoute, { method: 'POST', user: student, body: booking(beto, course) });
  expect(other.pricing.amount).toBe(45000);
});

it('group surcharge, coupon and package all start from the tutor price', async () => {
  const { ana, student, course } = await setup();
  await setPrice(ana, course, 50000);

  const group = await call(createIntentRoute, { method: 'POST', user: student, body: booking(ana, course, { groupSize: 3 }) });
  expect(group.pricing).toMatchObject({ amount: 60000, groupSurcharge: 10000 }); // 50.000 + 2 × 5.000

  const { code } = await createCoupon(); // 10 %
  expect(await call(couponRoute, { method: 'POST', user: student, body: { code, ...booking(ana, course) } }))
    .toMatchObject({ valid: true, pricing: { originalAmount: 50000, amount: 45000 } });

  const pkg = await call(packageRoute, { method: 'POST', user: student, body: { tutorId: ana.id, courseId: course.id, hours: 6, acceptTerms: true } });
  expect(pkg.checkout.purchase).toMatchObject({ pricePerHour: 50000, originalAmount: 300000, amount: 255000 });
});

it('the range is enforced and the recommended price is stored as "none of their own"', async () => {
  const { ana, course } = await setup();
  for (const [price, status] of [[40499, 422], [56251, 422], [40500, 200], [56250, 200]]) {
    expect([price, (await setPrice(ana, course, price)).status]).toEqual([price, status]);
  }
  expect(Number(await stored(ana, course))).toBe(56250); // the refused ones changed nothing
  await setPrice(ana, course, 45000);
  expect(await stored(ana, course)).toBeNull();
  await setPrice(ana, course, 50000);
  await setPrice(ana, course, null);
  expect(await stored(ana, course)).toBeNull();
});

it('when Calico changes the recommended price the charge stays inside the new range', async () => {
  const { ana, beto, course } = await setup();
  await setPrice(ana, course, 50000);
  await prisma.course.update({ where: { id: course.id }, data: { basePrice: 60000 } });
  expect([await seenPrice(ana, course), await seenPrice(beto, course)]).toEqual([54000, 60000]);
  expect(Number(await stored(ana, course))).toBe(50000);
});

it('only on courses of their own that are approved or paused', async () => {
  const { ana, student, course } = await setup();
  const other = await createCourse({ basePrice: 45000 });
  expect(await setPrice(ana, other, 50000)).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  await offerCourse(ana, other, 'Pending');
  expect(await setPrice(ana, other, 50000)).toMatchObject({ status: 409, code: 'INVALID_STATE' });
  await prisma.tutorCourse.updateMany({ where: { tutorId: ana.id, courseId: other.id }, data: { status: 'Paused' } });
  expect((await setPrice(ana, other, 50000)).status).toBe(200);
  expect((await setPrice(student, course, 50000)).status).toBe(403);

  const mine = await call(myCoursesRoute, { user: ana });
  expect(mine.courses.map((c) => [c.courseId, c.pricePerHour === null ? null : Number(c.pricePerHour)]).sort())
    .toEqual([[course.id, null], [other.id, 50000]].sort());
});
