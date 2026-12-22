import {
  PREPAID_REFUND_CAUSES,
  isPrepaid,
  packageWompiFee,
  prepaidBalance,
  prepaidClosing,
  prepaidDurations,
  prepaidExpiresAt,
  prepaidNotGiven,
  prepaidPurchase,
  prepaidRefund,
  prepaidSessionPricing,
  prepaidWompiShare,
  usesPackageHours,
} from '@/shared/payments/prepaid-package';
import { aggregateFinancials, paymentBreakdown, wompiFee } from '@/shared/payments/fees';

const PRICE = 45_000;
const START = new Date('2027-02-01T15:00:00Z').getTime();

/** The payment of a session of `minutes`, in the state the rules read. */
function book(pkg, payments, minutes, session = {}) {
  const pricing = prepaidSessionPricing(pkg, payments, minutes);
  return {
    ...pricing,
    session: {
      status: 'Accepted',
      cancellationRule: null,
      startTimestamp: new Date(START),
      endTimestamp: new Date(START + minutes * 60_000),
      ...session,
    },
  };
}

function bookAll(pkg, durations) {
  return durations.reduce((payments, minutes) => [...payments, book(pkg, payments, minutes)], []);
}

const sum = (rows, key) => rows.reduce((acc, r) => acc + r[key], 0);

describe('prepaidPurchase', () => {
  it.each([
    [3, 10, 100, 121_500],
    [5, 10, 100, 202_500],
    [6, 15, 100, 229_500],
    [8, 15, 100, 306_000],
    [11, 15, 100, 420_750],
    [12, 20, 75, 432_000],
  ])('%i h → %i %% off (tutor puts %i %%), charges %i', (hours, discountPercent, tutorSharePercent, amount) => {
    expect(prepaidPurchase({ pricePerHour: PRICE, hours })).toMatchObject({
      hours, committedMinutes: hours * 60, pricePerHour: PRICE, discountPercent, tutorSharePercent, amount,
      originalAmount: PRICE * hours, discountAmount: PRICE * hours - amount,
    });
  });

  it('refuses fewer than 3 h, half hours and a course without a price', () => {
    expect(prepaidPurchase({ pricePerHour: PRICE, hours: 2 })).toBeNull();
    expect(prepaidPurchase({ pricePerHour: PRICE, hours: 3.5 })).toBeNull();
    expect(prepaidPurchase({ pricePerHour: 0, hours: 8 })).toBeNull();
    expect(prepaidPurchase({ pricePerHour: null, hours: 8 })).toBeNull();
  });
});

describe('isPrepaid', () => {
  it('a package of today (manual, without paidAt) is not', () => {
    expect(isPrepaid({ paidAt: null })).toBe(false);
    expect(isPrepaid(null)).toBe(false);
    expect(isPrepaid({ paidAt: new Date() })).toBe(true);
  });
});

describe('prepaidExpiresAt', () => {
  it.each([
    ['2027-02-10T12:00:00Z', '2027-07-01T05:00:00.000Z'],
    ['2027-08-20T12:00:00Z', '2028-01-01T05:00:00.000Z'],
    // Almost over: the hours last until the end of the next semester.
    ['2026-12-22T12:00:00Z', '2027-07-01T05:00:00.000Z'],
    ['2027-06-10T12:00:00Z', '2028-01-01T05:00:00.000Z'],
  ])('bought %s → %s', (bought, expires) => {
    expect(prepaidExpiresAt(new Date(bought)).toISOString()).toBe(expires);
  });
});

describe('usesPackageHours', () => {
  it.each([
    ['booked', { status: 'Accepted' }, true],
    ['held, or the student did not come', { status: 'Completed' }, true],
    ['rejected', { status: 'Rejected' }, false],
    ['canceled 1 h or more before', { status: 'Canceled', cancellationRule: 'Early' }, false],
    ['canceled by the tutor or Calico', { status: 'Canceled', cancellationRule: 'Full' }, false],
    ['canceled in the last hour', { status: 'Canceled', cancellationRule: 'Late' }, true],
    ['no session', null, false],
  ])('%s', (_, session, expected) => {
    expect(usesPackageHours(session)).toBe(expected);
  });
});

describe('prepaidDurations', () => {
  it.each([
    [180, 120, [60, 90, 120]],
    [150, 120, [60, 90]], // 2 h would strand 30 min
    [90, 120, [90]], // 1 h would strand 30 min
    [90, 60, [60]], // …unless the tutor takes nothing longer
    [60, 120, [60]],
    [30, 120, []],
    [0, 120, []],
  ])('%i min left, tutor up to %i → %j', (left, max, expected) => {
    expect(prepaidDurations(left, max)).toEqual(expected);
  });
});

describe('prepaidSessionPricing', () => {
  it('8 h: one hour costs 38 250 and leaves the tutor 30 600', () => {
    const pkg = prepaidPurchase({ pricePerHour: PRICE, hours: 8 });
    expect(prepaidSessionPricing(pkg, [], 60)).toEqual({
      amount: 38_250, originalAmount: 45_000, discountAmount: 6_750, tutorPayoutBase: 38_250, tutorPayoutAmount: 30_600,
    });
  });

  it('12 h: one hour costs 36 000 and leaves the tutor 30 600, as in 8 h (Calico puts 5 of the 20 points)', () => {
    const pkg = prepaidPurchase({ pricePerHour: PRICE, hours: 12 });
    const pricing = prepaidSessionPricing(pkg, [], 60);
    expect(pricing).toMatchObject({ amount: 36_000, tutorPayoutBase: 38_250, tutorPayoutAmount: 30_600 });
    expect(paymentBreakdown(pricing).discountAbsorber).toBe('MIXED');
  });

  it('reads Prisma decimals as strings', () => {
    const pkg = {
      committedMinutes: 480, amount: '306000.00', pricePerHour: '45000.00', discountPercent: '15.00', tutorSharePercent: '100.00',
    };
    expect(prepaidSessionPricing(pkg, [], 90)).toMatchObject({ amount: 57_375, tutorPayoutAmount: 45_900 });
  });

  it('refuses more minutes than the ones left', () => {
    const pkg = prepaidPurchase({ pricePerHour: PRICE, hours: 3 });
    const payments = bookAll(pkg, [120]);
    expect(prepaidSessionPricing(pkg, payments, 90)).toBeNull();
    expect(prepaidSessionPricing(pkg, payments, 60)).not.toBeNull();
    expect(prepaidSessionPricing(pkg, payments, 0)).toBeNull();
  });

  it('the last session takes what is left, so odd prices lose no pesos', () => {
    const pkg = prepaidPurchase({ pricePerHour: 45_333, hours: 3 });
    const payments = bookAll(pkg, [60, 60, 60]);
    expect(sum(payments, 'amount')).toBe(pkg.amount);
    expect(prepaidBalance(pkg, payments)).toMatchObject({ remainingMinutes: 0, remainingAmount: 0 });
  });
});

describe('canceling and refunding', () => {
  const pkg = prepaidPurchase({ pricePerHour: PRICE, hours: 8 });
  const { STUDENT, PROVIDER } = PREPAID_REFUND_CAUSES;

  it('on time the hour comes back; in the last hour it is spent', () => {
    const early = [book(pkg, [], 60, { status: 'Canceled', cancellationRule: 'Early' })];
    const late = [book(pkg, [], 60, { status: 'Canceled', cancellationRule: 'Late' })];
    expect(prepaidBalance(pkg, early)).toMatchObject({ remainingMinutes: 480, remainingAmount: 306_000 });
    expect(prepaidBalance(pkg, late)).toMatchObject({ remainingMinutes: 420, remainingAmount: 267_750 });
  });

  it('nothing used → 95 % if the student gives it back later, everything if the tutor cannot go on', () => {
    expect(prepaidRefund(pkg, [], STUDENT)).toBe(290_700);
    expect(prepaidRefund(pkg, [], PROVIDER)).toBe(306_000);
  });

  it('the first 5 business days the student gets everything back, unless an hour was used', () => {
    const bought = { ...pkg, paidAt: new Date('2027-02-01T15:00:00Z') }; // a Monday
    const last = new Date('2027-02-09T04:59:59Z');
    const later = new Date('2027-02-09T05:00:00Z');
    expect(prepaidRefund(bought, [], STUDENT, last)).toBe(306_000);
    expect(prepaidRefund(bought, [], STUDENT, later)).toBe(290_700);
    expect(prepaidRefund(bought, bookAll(pkg, [60]), STUDENT, last)).toBe(0);
    // An hour booked and canceled on time is back in the package: nothing was used.
    expect(prepaidRefund(bought, [book(pkg, [], 60, { status: 'Canceled', cancellationRule: 'Early' })], STUDENT, last)).toBe(306_000);
  });

  it('later, the 5 % Calico keeps covers what Wompi charged, from the smallest package up', () => {
    for (const hours of [3, 6, 12, 40]) {
      const bought = prepaidPurchase({ pricePerHour: PRICE, hours });
      expect(bought.amount - prepaidRefund(bought, [], STUDENT)).toBeGreaterThan(wompiFee(bought.amount));
    }
  });

  it('one hour used → the student gets nothing back, and the unused hours if the tutor cannot go on', () => {
    const payments = bookAll(pkg, [60]);
    expect(prepaidRefund(pkg, payments, STUDENT)).toBe(0);
    expect(prepaidRefund(pkg, payments, PROVIDER)).toBe(267_750);
  });
});

describe('the Wompi fee is charged once', () => {
  it('the sessions of a package add up to the fee of the purchase', () => {
    const pkg = prepaidPurchase({ pricePerHour: PRICE, hours: 8 });
    const rows = bookAll(pkg, [120, 120, 90, 90, 60]).map((p) => ({
      ...p, viaWompi: false, wompiFee: prepaidWompiShare(p.amount, pkg.amount),
    }));
    const totals = aggregateFinancials(rows);
    expect(totals.gross).toBe(306_000);
    expect(totals.wompiFeeTotal).toBeCloseTo(wompiFee(306_000), 1);
    expect(totals.tutorPayout).toBe(244_800);
    expect(totals.calicoNet).toBeCloseTo(306_000 - 244_800 - wompiFee(306_000), 1);
  });

  it('a package without a charge has no fee', () => {
    expect(prepaidWompiShare(0, 0)).toBe(0);
  });
});

describe('the money of a package in Dinero', () => {
  const NOW = new Date(START + 90 * 60_000);
  const pkg = { ...prepaidPurchase({ pricePerHour: PRICE, hours: 8 }), refundAmount: null }; // 306,000
  const given = { status: 'Accepted', endTimestamp: new Date(START + 60 * 60_000) };
  const toCome = { status: 'Accepted', startTimestamp: new Date(START + 48 * 3_600_000), endTimestamp: new Date(START + 49 * 3_600_000) };
  const canceled = (cancellationRule) => ({ status: 'Canceled', cancellationRule });

  it('charged and not given: what was given or lost is out, what is booked is still in', () => {
    const one = (session) => [book(pkg, [], 60, session)];
    expect(prepaidNotGiven(pkg, [], NOW)).toEqual({ amount: 306_000, minutes: 480, tutorAmount: 244_800 });
    expect(prepaidNotGiven(pkg, one(given), NOW)).toEqual({ amount: 267_750, minutes: 420, tutorAmount: 214_200 });
    expect(prepaidNotGiven(pkg, one(canceled('Late')), NOW)).toEqual({ amount: 267_750, minutes: 420, tutorAmount: 214_200 });
    // Booked: its payment already says what the tutor gets.
    expect(prepaidNotGiven(pkg, one(toCome), NOW)).toEqual({ amount: 306_000, minutes: 480, tutorAmount: 214_200 });
    expect(prepaidNotGiven(pkg, one(canceled('Early')), NOW)).toEqual({ amount: 306_000, minutes: 480, tutorAmount: 244_800 });
  });

  it('nothing left to give', () => {
    const payments = bookAll(pkg, [120, 120, 120, 120]).map((p) => ({ ...p, session: { ...p.session, status: 'Completed' } }));
    expect(prepaidNotGiven(pkg, payments, NOW)).toEqual({ amount: 0, minutes: 0, tutorAmount: 0 });
  });

  it('closed: what nobody used stays with Calico, minus the refund', () => {
    const used = { ...book(pkg, [], 60, given), refundStatus: 'None' };
    const expired = prepaidClosing(pkg, [used]);
    expect(expired).toMatchObject({ unused: 267_750, kept: 267_750 });
    expect(expired.wompiFee + packageWompiFee({ ...used, package: { paidAt: NOW, amount: pkg.amount } })).toBeCloseTo(wompiFee(306_000), 6);
    expect(prepaidClosing({ ...pkg, refundAmount: '290700.00' }, [])).toEqual({ unused: 306_000, kept: 15_300, wompiFee: wompiFee(306_000) });
    // Canceled after the package was closed: the money goes back through its own payment.
    const later = { ...used, session: { ...used.session, ...canceled('Full') } };
    expect(prepaidClosing(pkg, [{ ...later, refundStatus: 'Pending' }]).unused).toBe(267_750);
    expect(prepaidClosing(pkg, [later]).unused).toBe(306_000);
  });

  it('any other payment pays its own fee', () => {
    expect(packageWompiFee({ amount: 45_000 })).toBeUndefined();
    expect(packageWompiFee({ amount: 45_000, package: { paidAt: null, amount: null } })).toBeUndefined();
  });
});

describe('any order of bookings and cancellations', () => {
  // Deterministic generator: a failure can be reproduced.
  let seed = 20261222;
  const rand = (n) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % n;
  };

  /** Rules broken by the current state of the package; plain checks, there are thousands of them. */
  function broken(pkg, payments) {
    const { usedAmount, remainingAmount, usedMinutes, remainingMinutes } = prepaidBalance(pkg, payments);
    return [
      usedMinutes + remainingMinutes !== pkg.committedMinutes && 'minutes',
      usedAmount + remainingAmount !== pkg.amount && 'pesos',
      remainingMinutes === 0 && remainingAmount !== 0 && 'pesos left without minutes',
      payments.some((p) => !(p.amount > 0)) && 'free session',
      payments.some((p) => p.tutorPayoutAmount > p.amount) && 'tutor gets more than was paid',
    ].filter(Boolean);
  }

  it('what is used plus what is left is always what was paid', () => {
    const failures = [];
    for (let run = 0; run < 3_000; run += 1) {
      const pkg = prepaidPurchase({ pricePerHour: 20_000 + rand(80_000), hours: 3 + rand(18) });
      const payments = [];
      for (let step = 0; step < 60; step += 1) {
        const live = payments.filter((p) => p.session.status === 'Accepted');
        if (live.length > 0 && rand(4) === 0) {
          Object.assign(live[rand(live.length)].session, {
            status: 'Canceled', cancellationRule: ['Early', 'Full', 'Late'][rand(3)],
          });
        } else {
          const options = prepaidDurations(prepaidBalance(pkg, payments).remainingMinutes);
          if (options.length === 0) break;
          payments.push(book(pkg, payments, options[rand(options.length)]));
        }
        const rules = broken(pkg, payments);
        if (rules.length > 0) failures.push({ run, step, pricePerHour: pkg.pricePerHour, hours: pkg.hours, rules });
      }
    }
    expect(failures).toEqual([]);
  });
});
