/**
 * @jest-environment node
 *
 * Only an admin can pay for a test course (TEST123): anybody else is refused
 * before a charge, a coupon hold or a package exists, whatever link they use.
 */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: { user: { findUnique: jest.fn() } } }));
jest.mock('@/lib/auth/middleware', () => ({ authenticateRequest: jest.fn(), tryAuthenticateRequest: jest.fn() }));
jest.mock('@/lib/auth/rateLimit', () => ({ rateLimit: jest.fn(() => null) }));
jest.mock('@/lib/services/academic.service', () => ({ getCourseCode: jest.fn() }));
jest.mock('@/lib/services/session.service', () => ({ assertSlotBookable: jest.fn().mockResolvedValue({}) }));
jest.mock('@/lib/services/session-checkout.service', () => ({ bookFreeSession: jest.fn() }));
jest.mock('@/lib/services/wompi.service', () => ({ createPaymentIntent: jest.fn(), generateReference: jest.fn() }));
jest.mock('@/lib/services/coupon.service', () => ({
  reserveForIntent: jest.fn(), releaseByReference: jest.fn(), isCouponError: jest.fn(() => false), COUPON_ERROR: {},
}));
jest.mock('@/lib/services/package-checkout.service', () => ({ startPurchase: jest.fn() }));
jest.mock('@/lib/payments/pricing', () => ({ resolveSessionAmount: jest.fn() }));

const prisma = require('@/lib/prisma').default;
const { authenticateRequest, tryAuthenticateRequest } = require('@/lib/auth/middleware');
const academicService = require('@/lib/services/academic.service');
const WompiService = require('@/lib/services/wompi.service');
const couponService = require('@/lib/services/coupon.service');
const sessionCheckout = require('@/lib/services/session-checkout.service');
const { startPurchase } = require('@/lib/services/package-checkout.service');
const { resolveSessionAmount } = require('@/lib/payments/pricing');
const { POST: createIntent } = require('@/app/api/payments/create-intent/route');
const { POST: buyPackage } = require('@/app/api/packages/checkout/route');

const post = (path, body) => new Request(`http://localhost/api/${path}`, { method: 'POST', body: JSON.stringify(body) });
const paySession = (extra) => createIntent(post('payments/create-intent', {
  tutorId: 'tutor-1',
  courseId: 'c-test',
  startTimestamp: '2027-02-15T13:00:00.000Z',
  endTimestamp: '2027-02-15T14:00:00.000Z',
  topicsToReview: 'Prueba',
  ...extra,
}));
const payPackage = () => buyPackage(post('packages/checkout', { tutorId: 'tutor-1', courseId: 'c-test', hours: 3, acceptTerms: true }));

function signInAs(role) {
  authenticateRequest.mockResolvedValue({ sub: 'u1' });
  tryAuthenticateRequest.mockResolvedValue({ sub: 'u1' });
  prisma.user.findUnique.mockResolvedValue({ role, isActive: true });
}

beforeEach(() => {
  jest.clearAllMocks();
  academicService.getCourseCode.mockResolvedValue({ code: 'TEST123' });
  resolveSessionAmount.mockResolvedValue({ amount: 3000, pricePerHour: 3000, hours: 1 });
  WompiService.createPaymentIntent.mockResolvedValue({ reference: 'TXN-X', checkoutUrl: 'https://checkout/x' });
  startPurchase.mockResolvedValue({ reference: 'PKG-X' });
});

it.each([['a full-price session', {}], ['a session with a coupon', { couponCode: 'GRATIS' }]])(
  'test_should_refuse_a_student_paying_for_%s', async (_name, extra) => {
    signInAs('STUDENT');
    expect((await paySession(extra)).status).toBe(404);
    expect(WompiService.createPaymentIntent).not.toHaveBeenCalled();
    expect(couponService.reserveForIntent).not.toHaveBeenCalled();
    expect(sessionCheckout.bookFreeSession).not.toHaveBeenCalled();
  },
);

it('test_should_refuse_a_student_buying_a_package', async () => {
  signInAs('STUDENT');
  const response = await payPackage();
  expect(response.status).toBe(404);
  expect((await response.json()).error).toBe('COURSE_NOT_FOUND');
  expect(startPurchase).not.toHaveBeenCalled();
});

it('test_should_let_an_admin_pay_for_both', async () => {
  signInAs('ADMIN');
  expect((await paySession()).status).toBe(200);
  expect((await payPackage()).status).toBe(200);
  expect(WompiService.createPaymentIntent).toHaveBeenCalledTimes(1);
  expect(startPurchase).toHaveBeenCalledTimes(1);
});
