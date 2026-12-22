import {
  isValidPackageHours,
  packagePricing,
  PACKAGE_TIER_RANGES,
  acceptsPackages,
  discountSplit,
  packageSettlement,
  tierForHours,
  tierForMinutes,
} from '@/shared/payments/package-math';
import { aggregateFinancials, paymentBreakdown, tutorPayout } from '@/shared/payments/fees';

describe('tierForHours', () => {
  it.each([
    [1, 0, 0],
    [2, 0, 0],
    [3, 10, 100],
    [5, 10, 100],
    [6, 15, 100],
    [8, 15, 100],
    [11, 15, 100],
    [12, 20, 75],
    [40, 20, 75],
  ])('%i h → %i %% (tutor %i %% of it)', (hours, discountPercent, tutorSharePercent) => {
    expect(tierForHours(hours)).toMatchObject({ discountPercent, tutorSharePercent });
  });

  it('counts fractional hours from minutes (5 h 30 min stays in the 10 % tier)', () => {
    expect(tierForMinutes(330).discountPercent).toBe(10);
    expect(tierForMinutes(360).discountPercent).toBe(15);
    expect(tierForMinutes(719).discountPercent).toBe(15);
    expect(tierForMinutes(720).discountPercent).toBe(20);
  });
});

describe('isValidPackageHours', () => {
  it('accepts whole hours from 3', () => {
    expect(isValidPackageHours(3)).toBe(true);
    expect(isValidPackageHours(8)).toBe(true);
    expect(isValidPackageHours(2)).toBe(false);
    expect(isValidPackageHours(4.5)).toBe(false);
    expect(isValidPackageHours('x')).toBe(false);
  });
});

describe('packagePricing', () => {
  const LIST = 110_000; // 2 h at 55 000

  it('3–5 h: 10 % off, all of it from the tutor', () => {
    const p = packagePricing({ originalAmount: LIST, ...tierForHours(4) });
    expect(p).toMatchObject({ finalAmount: 99_000, discountAmount: 11_000, tutorPayoutBase: 99_000 });
    expect(tutorPayout(p.tutorPayoutBase)).toBeCloseTo(79_200); // 80 % since 2027-1
  });

  it('6–11 h: 15 % off, all of it from the tutor', () => {
    const p = packagePricing({ originalAmount: LIST, ...tierForHours(8) });
    expect(p).toMatchObject({
      finalAmount: 93_500, discountAmount: 16_500, tutorPayoutBase: 93_500, tutorDiscount: 16_500, calicoDiscount: 0,
    });
    const b = paymentBreakdown({ ...p, amount: p.finalAmount, viaWompi: false });
    expect(b.tutorOwed).toBeCloseTo(74_800); // 80 % of 93 500
    expect(b.calicoNet).toBeCloseTo(18_700);
    expect(b.discountAbsorber).toBe('SHARED');
  });

  it('12 h or more: 20 % off, 15 % tutor and 5 % Calico; the tutor gets the same as at 15 %', () => {
    const p = packagePricing({ originalAmount: LIST, ...tierForHours(12) });
    expect(p).toMatchObject({ finalAmount: 88_000, tutorPayoutBase: 93_500, tutorDiscount: 16_500, calicoDiscount: 5_500 });
    expect(p.tutorPayoutBase).toBe(packagePricing({ originalAmount: LIST, ...tierForHours(8) }).tutorPayoutBase);
    const agg = aggregateFinancials([{ ...p, amount: p.finalAmount, viaWompi: false }]);
    expect(agg.calicoNet).toBeCloseTo(13_200); // 88 000 − 80 % of 93 500
    expect(agg.discountCalico).toBeCloseTo(5_500);
    expect(paymentBreakdown({ ...p, amount: p.finalAmount, viaWompi: false }).discountAbsorber).toBe('MIXED');
  });

  it('a package from before 2027-1 keeps the split it stored (15 %, half each)', () => {
    expect(packagePricing({ originalAmount: LIST, discountPercent: 15, tutorSharePercent: 50 }))
      .toMatchObject({ finalAmount: 93_500, tutorPayoutBase: 101_750, tutorDiscount: 8_250, calicoDiscount: 8_250 });
  });

  it('no tier: list price for everybody', () => {
    expect(packagePricing({ originalAmount: LIST, ...tierForHours(2) }))
      .toMatchObject({ finalAmount: LIST, discountAmount: 0, tutorPayoutBase: LIST });
  });
});

describe('packageSettlement', () => {
  const session = (tier) => {
    const p = packagePricing({ originalAmount: 110_000, ...tier });
    return { originalAmount: p.originalAmount, discountAmount: p.discountAmount, minutes: 120 };
  };
  const t8 = tierForHours(8);

  it('8 h agreed, 6 taken: still in the 15 % tier, nothing to return', () => {
    const r = packageSettlement({ discountPercent: 15, payments: [session(t8), session(t8), session(t8)] });
    expect(r).toMatchObject({ usedMinutes: 360, settlementAmount: 0 });
  });

  it('8 h agreed, 4 taken: returns the gap down to the 10 % tier', () => {
    const r = packageSettlement({ discountPercent: 15, payments: [session(t8), session(t8)] });
    // each: got 16 500, deserved 11 000 → 5 500 × 2
    expect(r).toMatchObject({ usedMinutes: 240, settlementAmount: 11_000 });
    expect(r.actualTier.discountPercent).toBe(10);
  });

  it('8 h agreed, 2 taken: returns the whole discount', () => {
    const r = packageSettlement({ discountPercent: 15, payments: [session(t8)] });
    expect(r.settlementAmount).toBe(16_500);
  });

  it('a 9 h package created at 20 % owes nothing once its 9 h are taken, though 9 h is 15 % today', () => {
    const old = packagePricing({ originalAmount: 55_000, discountPercent: 20, tutorSharePercent: 50 });
    const payments = Array.from({ length: 9 }, () => ({ ...old, minutes: 60 }));
    expect(packageSettlement({ committedMinutes: 540, discountPercent: 20, payments }).settlementAmount).toBe(0);
    expect(packageSettlement({ committedMinutes: 540, discountPercent: 20, payments: payments.slice(1) }).settlementAmount).toBe(22_000);
  });
});

it('explains the tiers from fewer to more hours, with no gaps', () => {
  expect(PACKAGE_TIER_RANGES.map((r) => [r.minHours, r.maxHours, r.discountPercent, r.tutorSharePercent])).toEqual([
    [3, 5, 10, 100], [6, 11, 15, 100], [12, null, 20, 75],
  ]);
});

it('says how many points each one puts', () => {
  expect(discountSplit(tierForHours(8))).toEqual({ tutorPercent: 15, calicoPercent: 0 });
  expect(discountSplit(tierForHours(12))).toEqual({ tutorPercent: 15, calicoPercent: 5 });
  expect(discountSplit({ discountPercent: '15.00', tutorSharePercent: '50.00' })).toEqual({ tutorPercent: 7.5, calicoPercent: 7.5 });
});

it('a tutor agrees with packages unless they said no', () => {
  expect(acceptsPackages(null)).toBe(true);
  expect(acceptsPackages({})).toBe(true);
  expect(acceptsPackages({ acceptsPackages: true })).toBe(true);
  expect(acceptsPackages({ acceptsPackages: false })).toBe(false);
});
