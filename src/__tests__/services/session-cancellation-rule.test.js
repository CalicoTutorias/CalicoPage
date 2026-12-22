/** The cancellation rule (plan F7): who can cancel, and what it does to the money. */
import {
  cancellationRuleFor, cancellationSplit, needsRefundMethod, sessionRefund,
} from '@/shared/sessions/cancellation';

const NOW = new Date('2027-02-01T15:00:00Z');
const startIn = (minutes) => new Date(NOW.getTime() + minutes * 60_000);
const ruleOf = (role, minutes) => cancellationRuleFor({ role, startTimestamp: startIn(minutes) }, NOW);

describe('cancellationRuleFor', () => {
  it.each([
    [24 * 60, 'Early'], [60, 'Early'], [59, 'Late'], [1, 'Late'], [0, null], [-5, null],
  ])('student, %i minutes before → %s', (minutes, rule) => {
    expect(ruleOf('student', minutes)).toBe(rule);
  });

  it.each([[24 * 60, 'Full'], [360, 'Full'], [359, null], [-5, null]])('tutor, %i minutes before → %s', (minutes, rule) => {
    expect(ruleOf('tutor', minutes)).toBe(rule);
  });

  it('never allows it without a valid start', () => {
    expect(cancellationRuleFor({ role: 'student', startTimestamp: undefined }, NOW)).toBeNull();
    expect(cancellationRuleFor({ role: 'tutor', startTimestamp: undefined }, NOW)).toBeNull();
  });
});

describe('cancellationSplit', () => {
  it.each([
    ['Full', { amount: 45000 }, 45000, 0],
    ['Early', { amount: 45000 }, 42750, 0],
    ['Late', { amount: 45000 }, 20250, 18000],
    ['Late, coupon Calico absorbs', { amount: '40500.00', tutorPayoutBase: '45000.00' }, 18225, 18000],
    ['Late, shared coupon', { amount: 36000, tutorPayoutBase: 36000 }, 16200, 14400],
    ['Late, 100 % coupon', { amount: 0, tutorPayoutBase: 45000 }, 0, 18000],
  ])('%s', (name, payment, refund, tutor) => {
    expect(cancellationSplit(name.split(',')[0], payment)).toEqual({ refund, tutor });
  });
});

describe('what the student gets back', () => {
  it('only counts what was really charged', () => {
    expect(sessionRefund('Early', [{ status: 'paid', amount: '45000' }, { status: 'pending', amount: 90000 }])).toBe(42750);
    expect(sessionRefund('Early', undefined)).toBe(0);
  });

  it('asks how to refund only when someone else canceled and there is money to give back', () => {
    const session = {
      status: 'Canceled', cancelledBy: 'tutor', refundMethod: null,
      participants: [{ studentId: 'st' }], payments: [{ status: 'paid', amount: 45000, refundStatus: 'Pending' }],
    };
    expect(needsRefundMethod(session)).toBe(true);
    expect(needsRefundMethod({ ...session, cancelledBy: 'st' })).toBe(false);
    expect(needsRefundMethod({ ...session, refundMethod: 'nequi' })).toBe(false);
    expect(needsRefundMethod({ ...session, status: 'Accepted' })).toBe(false);
    expect(needsRefundMethod({ ...session, payments: [{ status: 'pending', amount: 45000 }] })).toBe(false);
    expect(needsRefundMethod({ ...session, payments: [{ status: 'paid', amount: 45000, refundStatus: 'Refunded' }] })).toBe(false);
  });
});
