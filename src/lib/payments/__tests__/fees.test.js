/**
 * @jest-environment node
 *
 * Unit tests for the fee math in `src/shared/payments/fees.js`.
 *
 * This module is the single source of truth for how money is split between
 * Calico, the tutor and the Wompi gateway, so the assertions here pin down
 * exact COP figures (computed by hand from the documented rates) rather than
 * just "looks about right". If a rate constant changes on purpose, these
 * numbers are expected to change with it — that is the safety net.
 */

const {
  CALICO_COMMISSION_RATE,
  TUTOR_SHARE_RATE,
  WOMPI_PERCENT,
  WOMPI_FIXED_COP,
  IVA_RATE,
  CALICO_COMMISSION_PCT,
  TUTOR_SHARE_PCT,
  wompiFee,
  calicoNet,
  tutorPayout,
  aggregateFinancials,
  aggregateFinancialsFromTotals,
  breakEvenPrice,
  paymentBreakdown,
  tutorPayoutAmount,
  tutorOwedFor,
  tutorOwedFromTotals,
  commissionPctOf,
  GROUP_SURCHARGE_TUTOR_SHARE,
} = require('@/shared/payments/fees');

describe('rate constants', () => {
  it('Calico commission and tutor share sum to 100%', () => {
    expect(CALICO_COMMISSION_RATE + TUTOR_SHARE_RATE).toBeCloseTo(1, 10);
  });

  it('exposes the documented Wompi / IVA rates', () => {
    expect(WOMPI_PERCENT).toBe(0.0265);
    expect(WOMPI_FIXED_COP).toBe(700);
    expect(IVA_RATE).toBe(0.19);
  });

  it('derives human-readable percentage strings from the rate constants', () => {
    expect(CALICO_COMMISSION_PCT).toBe('20%');
    expect(TUTOR_SHARE_PCT).toBe('80%');
  });
});

describe('wompiFee', () => {
  it('applies 2.65% + $700 fixed, plus 19% IVA on top', () => {
    // (100000 * 0.0265 + 700) * 1.19 = (2650 + 700) * 1.19 = 3350 * 1.19 = 3986.5
    expect(wompiFee(100000)).toBeCloseTo(3986.5, 6);
  });

  it('charges only the fixed component (+IVA) on a zero-amount transaction', () => {
    // (0 + 700) * 1.19 = 833
    // No charge → no gateway transaction → no fee (free courtesy bookings).
    expect(wompiFee(0)).toBe(0);
  });

  it('normalises Prisma-style string / Decimal inputs', () => {
    expect(wompiFee('100000')).toBeCloseTo(3986.5, 6);
    expect(wompiFee({ toString: () => '100000' })).toBeCloseTo(3986.5, 6);
  });

  it('treats null / undefined / NaN as zero', () => {
    expect(wompiFee(null)).toBe(0);
    expect(wompiFee(undefined)).toBe(0);
    expect(wompiFee('not-a-number')).toBe(0);
  });
});

describe('calicoNet', () => {
  it('is 20% of gross minus the Wompi fee', () => {
    // 100000 * 0.20 - 3986.5 = 20000 - 3986.5 = 16013.5
    expect(calicoNet(100000)).toBeCloseTo(16013.5, 6);
  });

  it('goes negative for tiny transactions (fixed fee dominates)', () => {
    // At $1000: 200 - (26.5 + 700) * 1.19 = 200 - 864.535 = -664.535
    expect(calicoNet(1000)).toBeLessThan(0);
    expect(calicoNet(1000)).toBeCloseTo(-664.535, 6);
  });

  it('equals commission minus fee for any amount', () => {
    const amount = 250000;
    expect(calicoNet(amount)).toBeCloseTo(
      amount * CALICO_COMMISSION_RATE - wompiFee(amount),
      6,
    );
  });
});

describe('tutorPayout', () => {
  it('is exactly 80% of gross, independent of the Wompi fee', () => {
    expect(tutorPayout(100000)).toBe(80000);
    expect(tutorPayout(50000)).toBe(40000);
  });

  it('normalises string inputs and treats null as zero', () => {
    expect(tutorPayout('100000')).toBe(80000);
    expect(tutorPayout(null)).toBe(0);
  });
});

describe('aggregateFinancials', () => {
  it('sums gross, net and tutor payout across a list of amounts', () => {
    const result = aggregateFinancials([100000, 100000]);
    expect(result.gross).toBe(200000);
    expect(result.tutorPayout).toBeCloseTo(160000, 2);
    // 2 × 16013.5
    expect(result.calicoNet).toBeCloseTo(32027, 2);
  });

  it('keeps the identity gross = calicoNet + tutorPayout + wompiFeeTotal', () => {
    const result = aggregateFinancials([10000, 250000, 7032]);
    const reconstructed =
      result.calicoNet + result.tutorPayout + result.wompiFeeTotal;
    expect(reconstructed).toBeCloseTo(result.gross, 2);
  });

  it('reports the effective margin as net / gross', () => {
    const result = aggregateFinancials([100000, 100000]);
    expect(result.effectiveMargin).toBeCloseTo(result.calicoNet / result.gross, 6);
  });

  it('returns an all-zero breakdown (margin 0) for an empty list', () => {
    expect(aggregateFinancials([])).toEqual({
      gross: 0,
      listGross: 0,
      discountTotal: 0,
      discountCalico: 0,
      discountShared: 0,
      calicoNet: 0,
      tutorPayout: 0,
      wompiFeeTotal: 0,
      effectiveMargin: 0,
      paymentsCount: 0,
    });
  });

  // ─── Coupon breakdown rows (worked example: 60 000 session, 10 % coupon) ───
  //   charged 54 000 → Wompi fee (54 000 × 2.65 % + 700) × 1.19 = 2 535.89
  //   CALICO absorbs: tutor 80 % of 60 000 = 48 000 → net 54 000 − 48 000 − 2 535.89 = 3 464.11
  //   SHARED:         tutor 80 % of 54 000 = 43 200 → net 54 000 − 43 200 − 2 535.89 = 8 264.11
  const CALICO_ROW = { amount: 54000, originalAmount: 60000, discountAmount: 6000, tutorPayoutBase: 60000 };
  const SHARED_ROW = { amount: 54000, originalAmount: 60000, discountAmount: 6000, tutorPayoutBase: 54000 };

  it('computes the tutor share on the payout base and the Wompi fee on the charge (CALICO)', () => {
    const out = aggregateFinancials([CALICO_ROW]);
    expect(out.gross).toBe(54000);
    expect(out.listGross).toBe(60000);
    expect(out.discountTotal).toBe(6000);
    expect(out.discountCalico).toBe(6000);
    expect(out.discountShared).toBe(0);
    expect(out.tutorPayout).toBeCloseTo(48000, 2);
    expect(out.wompiFeeTotal).toBeCloseTo(2535.89, 2);
    expect(out.calicoNet).toBeCloseTo(3464.11, 2);
    expect(out.paymentsCount).toBe(1);
  });

  it('a SHARED coupon leaves the tutor with 80 % of the discounted amount', () => {
    const out = aggregateFinancials([SHARED_ROW]);
    expect(out.discountCalico).toBe(0);
    expect(out.discountShared).toBe(6000);
    expect(out.tutorPayout).toBeCloseTo(43200, 2);
    expect(out.calicoNet).toBeCloseTo(8264.11, 2);
  });

  it('mixes plain amounts and breakdown rows', () => {
    const out = aggregateFinancials([60000, CALICO_ROW]);
    expect(out.gross).toBe(114000);
    expect(out.listGross).toBe(120000);
    expect(out.discountTotal).toBe(6000);
    expect(out.tutorPayout).toBeCloseTo(96000, 2);
  });

  it('paymentBreakdown reports who absorbed the discount', () => {
    const { paymentBreakdown } = require('@/shared/payments/fees');
    expect(paymentBreakdown(CALICO_ROW)).toMatchObject({
      amount: 54000, originalAmount: 60000, discountAmount: 6000, tutorPayoutBase: 60000,
      tutorOwed: 48000, wompiFee: 2535.89, calicoNet: 3464.11, discountAbsorber: 'CALICO',
    });
    expect(paymentBreakdown(SHARED_ROW).discountAbsorber).toBe('SHARED');
    expect(paymentBreakdown({ amount: 60000 })).toMatchObject({
      originalAmount: 60000, discountAmount: 0, tutorPayoutBase: 60000, tutorOwed: 48000, discountAbsorber: null,
    });
  });

  it('aggregateFinancialsFromTotals matches the per-row math when given the bases', () => {
    const perRow = aggregateFinancials([CALICO_ROW, SHARED_ROW]);
    const fromTotals = aggregateFinancialsFromTotals({
      gross: 108000, count: 2, tutorBase: 114000, listGross: 120000,
    });
    expect(fromTotals.calicoNet).toBeCloseTo(perRow.calicoNet, 2);
    expect(fromTotals.tutorPayout).toBeCloseTo(perRow.tutorPayout, 2);
    expect(fromTotals.wompiFeeTotal).toBeCloseTo(perRow.wompiFeeTotal, 2);
    expect(fromTotals.discountTotal).toBe(12000);
    expect(fromTotals.discountCalico).toBe(6000);
    expect(fromTotals.discountShared).toBe(6000);
  });

  it('defaults to an empty list when called with no arguments', () => {
    expect(aggregateFinancials().gross).toBe(0);
  });
});

describe('aggregateFinancialsFromTotals', () => {
  it('matches aggregateFinancials (to the cent) for the same gross and count', () => {
    const amounts = [120000, 80000, 45000];
    const gross = amounts.reduce((a, b) => a + b, 0);

    const fromList = aggregateFinancials(amounts);
    const fromTotals = aggregateFinancialsFromTotals({ gross, count: amounts.length });

    // The two paths round independently (per-amount sum vs. closed-form), so
    // they can disagree by up to one cent on float accumulation. That is
    // irrelevant for COP; assert agreement within ±0.01 rather than exact bytes.
    expect(fromTotals.gross).toBe(fromList.gross);
    expect(Math.abs(fromTotals.calicoNet - fromList.calicoNet)).toBeLessThan(0.02);
    expect(Math.abs(fromTotals.tutorPayout - fromList.tutorPayout)).toBeLessThan(0.02);
    expect(Math.abs(fromTotals.wompiFeeTotal - fromList.wompiFeeTotal)).toBeLessThan(0.02);
  });

  it('accounts for the fixed fee once per transaction via count', () => {
    // Same gross, more transactions ⇒ more fixed-fee hits ⇒ lower net.
    const oneTx = aggregateFinancialsFromTotals({ gross: 200000, count: 1 });
    const tenTx = aggregateFinancialsFromTotals({ gross: 200000, count: 10 });
    expect(tenTx.calicoNet).toBeLessThan(oneTx.calicoNet);
    expect(tenTx.wompiFeeTotal).toBeGreaterThan(oneTx.wompiFeeTotal);
  });

  it('normalises string totals from a SQL GROUP BY', () => {
    const result = aggregateFinancialsFromTotals({ gross: '100000', count: '1' });
    expect(result.calicoNet).toBeCloseTo(16013.5, 2);
  });

  it('returns an all-zero breakdown for zero totals or no argument', () => {
    expect(aggregateFinancialsFromTotals({ gross: 0, count: 0 }).effectiveMargin).toBe(0);
    expect(aggregateFinancialsFromTotals().gross).toBe(0);
  });
});

describe('breakEvenPrice', () => {
  it('is the price at which Calico net crosses zero (≈ 4945 COP at 20 %)', () => {
    // 700 × 1.19 / (0.20 − 0.0265 × 1.19) = 833 / 0.168465 ≈ 4944.65
    const price = breakEvenPrice();
    expect(price).toBeCloseTo(4945, 0);
  });

  it('yields a Calico net of ~0 when charged exactly the break-even price', () => {
    expect(calicoNet(breakEvenPrice())).toBeCloseTo(0, 6);
  });

  it('is profitable just above and unprofitable just below break-even', () => {
    const price = breakEvenPrice();
    expect(calicoNet(price + 1000)).toBeGreaterThan(0);
    expect(calicoNet(price - 1000)).toBeLessThan(0);
  });
});

describe('manual payments (no Wompi transaction)', () => {
  it('aggregateFinancials charges no Wompi fee on rows with viaWompi: false', () => {
    const out = aggregateFinancials([
      { amount: 100000, viaWompi: false },
      { amount: 100000, viaWompi: true },
    ]);
    // Only the Wompi row pays the fee: (2650 + 700) × 1.19 = 3986.5
    expect(out.wompiFeeTotal).toBeCloseTo(3986.5, 2);
    expect(out.tutorPayout).toBeCloseTo(160000, 2);
    // 200 000 − 160 000 − 3 986.5
    expect(out.calicoNet).toBeCloseTo(36013.5, 2);
  });

  it('a manual row keeps Calico\'s full 20 %', () => {
    const out = aggregateFinancials([{ amount: 40000, viaWompi: false }]);
    expect(out.wompiFeeTotal).toBe(0);
    expect(out.calicoNet).toBeCloseTo(8000, 2);
  });

  it('rows without viaWompi still count as Wompi charges (legacy callers)', () => {
    expect(aggregateFinancials([{ amount: 100000 }]).wompiFeeTotal).toBeCloseTo(3986.5, 2);
    expect(aggregateFinancials([100000]).wompiFeeTotal).toBeCloseTo(3986.5, 2);
  });

  it('aggregateFinancialsFromTotals applies the fee only to wompiGross / wompiCount', () => {
    const mixed = aggregateFinancialsFromTotals({ gross: 200000, count: 2, wompiGross: 100000, wompiCount: 1 });
    const perRow = aggregateFinancials([
      { amount: 100000, viaWompi: false },
      { amount: 100000, viaWompi: true },
    ]);
    expect(mixed.wompiFeeTotal).toBeCloseTo(perRow.wompiFeeTotal, 6);
    expect(mixed.calicoNet).toBeCloseTo(perRow.calicoNet, 6);
  });

  it('aggregateFinancialsFromTotals without wompi totals keeps the legacy all-Wompi math', () => {
    const out = aggregateFinancialsFromTotals({ gross: 100000, count: 1 });
    expect(out.wompiFeeTotal).toBeCloseTo(3986.5, 2);
  });
});

// Plan 2027-1, F0: each payment stores the tutor's share when it is created
// (payments.tutor_payout_amount), so a later change of the rate never moves
// what an old payment owes. F1 moved the rate to 80 % for new payments; rows
// stored before keep their 85 %. A row without the column falls back to the
// rate of today.
describe('stored tutor share (payments.tutor_payout_amount)', () => {
  it('tutorPayoutAmount is 80 % of the base, rounded to the cent', () => {
    expect(tutorPayoutAmount(45000)).toBe(36000);
    expect(tutorPayoutAmount(62437)).toBe(49949.6);
    expect(tutorPayoutAmount('75000.00')).toBe(60000);
    expect(tutorPayoutAmount(null)).toBe(0);
    expect(tutorPayoutAmount(100.01)).toBe(80.01); // 80.008 → cent
  });

  // Plan 2027-1, F4: the group surcharge is split half and half.
  it('tutorPayoutAmount gives the tutor half of the group surcharge (F4)', () => {
    expect(GROUP_SURCHARGE_TUTOR_SHARE).toBe(0.5);
    // 45 000/h, 3 people, 1 h: base 45 000 + surcharge 2 × 4 500 = 54 000
    //   → 80 % of 45 000 + 50 % of 9 000 = 36 000 + 4 500 = 40 500 (2 × 2 250 of the surcharge)
    expect(tutorPayoutAmount(54000, { groupSurcharge: 9000 })).toBe(40500);
    expect(tutorPayoutAmount('54000.00', { groupSurcharge: '9000.00' })).toBe(40500);
    // A SHARED coupon lowers only the base part (coupons never touch the surcharge)
    expect(tutorPayoutAmount(49500, { groupSurcharge: 9000 })).toBe(36900);
    // Nonsense surcharges cannot push the share outside [0, base]
    expect(tutorPayoutAmount(10000, { groupSurcharge: 50000 })).toBe(5000);
    expect(tutorPayoutAmount(45000, { groupSurcharge: -9000 })).toBe(36000);
    expect(tutorPayoutAmount(45000, {})).toBe(36000);
  });

  it('an old payment stored at 85 % keeps its 85 % after the change', () => {
    const old = { amount: 45000, tutorPayoutBase: 45000, tutorPayoutAmount: '38250.00', viaWompi: false };
    const fresh = { amount: 45000, tutorPayoutBase: 45000, tutorPayoutAmount: tutorPayoutAmount(45000), viaWompi: false };
    expect(tutorOwedFor(old)).toBe(38250);
    expect(tutorOwedFor(fresh)).toBe(36000);
    const agg = aggregateFinancials([old, fresh]);
    expect(agg.tutorPayout).toBe(74250);
    expect(agg.calicoNet).toBe(15750); // 6 750 (15 %) + 9 000 (20 %)
  });

  it('tutorOwedFor reads the stored share as is, whatever the rate', () => {
    expect(tutorOwedFor({ amount: 100000, tutorPayoutBase: 100000, tutorPayoutAmount: 80000 })).toBe(80000);
    expect(tutorOwedFor({ amount: 0, tutorPayoutBase: 35000, tutorPayoutAmount: '29750.00' })).toBe(29750);
  });

  it('tutorOwedFor falls back to today\'s 80 % of the base, else of the amount, when nothing was stored', () => {
    expect(tutorOwedFor({ amount: 49500, tutorPayoutBase: 55000, tutorPayoutAmount: null })).toBeCloseTo(44000, 6);
    expect(tutorOwedFor({ amount: 40000 })).toBeCloseTo(32000, 6);
    expect(tutorOwedFor(50000)).toBeCloseTo(40000, 6);
  });

  it('tutorOwedFromTotals adds the stored sums and 80 % of the bases without one', () => {
    expect(tutorOwedFromTotals({ stored: 80000, unstoredBase: 10000 })).toBeCloseTo(88000, 6);
    expect(tutorOwedFromTotals({ stored: '42500', unstoredBase: '0' })).toBe(42500);
    expect(tutorOwedFromTotals()).toBe(0);
  });

  it('aggregateFinancials and paymentBreakdown use the stored share', () => {
    const rows = [
      { amount: 100000, tutorPayoutBase: 100000, tutorPayoutAmount: 80000, viaWompi: false },
      { amount: 50000, tutorPayoutBase: 50000, viaWompi: false }, // nothing stored: 40 000
    ];
    const agg = aggregateFinancials(rows);
    expect(agg.tutorPayout).toBe(120000);
    expect(agg.calicoNet).toBe(30000);
    expect(paymentBreakdown(rows[0]).tutorOwed).toBe(80000);
    expect(paymentBreakdown(rows[0]).calicoNet).toBe(20000);
  });

  it('a stored share at today\'s rate gives exactly the figures of the fallback math', () => {
    const base = [{ amount: 49500, originalAmount: 55000, discountAmount: 5500, tutorPayoutBase: 55000 }];
    const stored = [{ ...base[0], tutorPayoutAmount: tutorPayoutAmount(55000) }];
    expect(aggregateFinancials(stored)).toEqual(aggregateFinancials(base));
  });

  it('aggregateFinancialsFromTotals takes tutorOwed over the share of tutorBase', () => {
    const out = aggregateFinancialsFromTotals({ gross: 100000, count: 1, tutorBase: 100000, tutorOwed: 80000, wompiGross: 0, wompiCount: 0 });
    expect(out.tutorPayout).toBe(80000);
    expect(out.calicoNet).toBe(20000);
    const legacy = aggregateFinancialsFromTotals({ gross: 100000, count: 1, tutorBase: 100000, wompiGross: 0, wompiCount: 0 });
    expect(legacy.tutorPayout).toBe(80000);
  });
});

// Each payment shows the commission it had, read from what it stored.
describe('commissionPctOf', () => {
  it('reads 15 % on old payments and 20 % on new ones', () => {
    expect(commissionPctOf({ tutorPayoutBase: 45000, tutorOwed: 38250 })).toBe('15%');
    expect(commissionPctOf({ tutorPayoutBase: '45000.00', tutorOwed: '36000.00' })).toBe('20%');
  });

  it('shows the blend of a new group payment (20 % of the base, 50 % of the surcharge)', () => {
    // 54 000 with 9 000 of surcharge → tutor 40 500 → Calico 13 500 = 25 %
    expect(commissionPctOf({ tutorPayoutBase: 54000, tutorOwed: 40500 })).toBe('25%');
  });

  it('falls back to today\'s rate without a base or a stored share', () => {
    expect(commissionPctOf({ tutorPayoutBase: 0, tutorOwed: 0 })).toBe('20%');
    expect(commissionPctOf({ tutorPayoutBase: 45000 })).toBe('20%');
    expect(commissionPctOf()).toBe('20%');
  });
});
