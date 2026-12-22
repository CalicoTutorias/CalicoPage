import { computeEventEarnings } from '../event-earnings';
import {
  REPASO_POLICY, repasoForecast, repasoHours, repasoMinStudents, repasoSuggestedPrice, repasoTutorMin,
} from '@/shared/payments/repaso-pricing';
import { wompiFee } from '@/shared/payments/fees';

const PRICE = 16_350;
const net = PRICE - wompiFee(PRICE);
const earn = (n, over = {}) => {
  const amounts = Array.from({ length: n }, () => PRICE);
  return computeEventEarnings({
    earningsRule: 'LEVEL_BASED', hours: 2, price: PRICE, amounts, wompiCharges: amounts,
    tutorIds: ['t1'], tutorMinPayout: 135_000, ...over,
  });
};

describe('suggested amounts', () => {
  it('pins the numbers the team decided', () => {
    expect(REPASO_POLICY).toMatchObject({ tutorFactor: 1.5, calicoMin: 30_000, minStudents: 11, extraTutorShare: 0.3 });
  });

  it.each([['Introductory', 105_000], ['Foundational', 135_000], ['Challenging', 165_000], [undefined, 135_000]])(
    '2 h of %s: %i per tutor', (level, expected) => expect(repasoTutorMin({ level, hours: 2 })).toBe(expected),
  );

  it('has no minimum until there are hours', () => {
    expect(repasoTutorMin({ level: 'Foundational', hours: 0 })).toBeNull();
    expect(repasoSuggestedPrice({ tutorMin: null })).toBeNull();
  });

  it('the example of the team: 16.350 through Wompi, 15.000 by transfer', () => {
    expect(repasoSuggestedPrice({ tutorMin: 135_000 })).toBe(16_350);
    expect(repasoSuggestedPrice({ tutorMin: 135_000, viaWompi: false })).toBe(15_000);
  });

  it.each([1, 2, 3])('with 11 students and %i tutor(s) both minimums are always covered', (tutorsCount) => {
    for (const tutorMin of [52_500, 105_000, 135_000, 165_000, 412_500]) {
      for (const viaWompi of [true, false]) {
        const price = repasoSuggestedPrice({ tutorMin, tutorsCount, viaWompi });
        const f = repasoForecast({ price, tutorMin, tutorsCount, viaWompi });
        expect(f.tutors).toBe(tutorMin * tutorsCount);
        expect(f.calico).toBeGreaterThanOrEqual(30_000);
        expect(f.calico).toBeLessThan(30_000 + 11 * 50);
        expect(f.belowCalicoMin).toBe(false);
      }
    }
  });

  it('warns when the discount for the first ones leaves Calico below its minimum', () => {
    const f = repasoForecast({ price: PRICE, tutorMin: 135_000, earlyBirdSlots: 5, earlyBirdPercent: 20 });
    expect(f.belowCalicoMin).toBe(true);
    expect(f.calico).toBeLessThan(30_000);
  });

  it('measures the hours of one day, several days or a time to be confirmed', () => {
    const day = { startsAt: '2026-10-18T05:00:00Z', endsAt: '2026-10-19T04:59:00Z' };
    expect(repasoHours({ startsAt: '2026-10-18T23:00:00Z', endsAt: '2026-10-19T01:30:00Z' })).toBe(2.5);
    expect(repasoHours({ ...day, timeTbc: true, durationHours: 3 })).toBe(3);
    expect(repasoHours({ ...day, sessions: [
      { startsAt: '2026-10-18T15:00:00Z', endsAt: '2026-10-18T17:00:00Z', durationHours: null },
      { startsAt: '2026-10-20T15:00:00Z', endsAt: '2026-10-20T16:00:00Z', durationHours: null },
    ] })).toBe(3);
  });
});

describe('earnings of a LEVEL_BASED repaso', () => {
  it('11 students: the tutor gets 135.000 and Calico about 30.000', () => {
    const e = earn(11);
    expect(e).toMatchObject({ earningsRule: 'LEVEL_BASED', meetsMinimum: true, minConfirmed: 11, tutorPayout: 135_000, tutorExtra: 0 });
    expect(e.calicoNet).toBeGreaterThanOrEqual(30_000);
    expect(e.calicoNet).toBeLessThan(30_100);
  });

  it('15 students: 30 % of the net of the 4 extra ones for the tutor, 70 % for Calico', () => {
    const e = earn(15);
    expect(e.tutorExtra).toBe(Math.round(4 * net * 0.3)); // ~4.500 each
    expect(e.calicoNet - earn(11).calicoNet).toBeCloseTo(4 * net * 0.7, -1); // ~10.500 each
    expect(e.tutorPayout + e.calicoNet).toBe(e.netCollected);
  });

  it('only what was paid after the 11th counts, in confirmation order', () => {
    const amounts = [...Array(11).fill(PRICE), 5_000];
    expect(earn(0, { amounts, wompiCharges: amounts }).tutorExtra).toBe(Math.round((5_000 - wompiFee(5_000)) * 0.3));
  });

  it('several tutors: each has the minimum and the extra is split', () => {
    const e = earn(15, { tutorIds: ['t1', 't2'], price: 28_550 });
    expect(e.tutorBase).toBe(270_000);
    expect(e.perTutor.reduce((a, p) => a + p.amount, 0)).toBe(e.tutorPayout);
  });

  it('by transfer there is no Wompi fee', () => {
    const e = earn(12, { amounts: Array(12).fill(15_000), wompiCharges: [], price: 15_000 });
    expect(e).toMatchObject({ wompiFees: 0, tutorExtra: 4_500, calicoNet: 40_500 });
  });

  it('10 students: nobody is owed while it can still be cancelled, the minimum once it was held', () => {
    expect(earn(10)).toMatchObject({ meetsMinimum: false, tutorPayout: 0, calicoNet: 0 });
    const held = earn(10, { held: true });
    expect(held).toMatchObject({ meetsMinimum: true, tutorPayout: 135_000 });
    expect(held.calicoNet).toBe(held.netCollected - 135_000);
    expect(earn(0, { held: true })).toMatchObject({ meetsMinimum: false, tutorPayout: 0 });
  });

  it('free, or with tutors who do not charge: no minimum of students', () => {
    const free = { price: 0, amounts: [0, 0], wompiCharges: [] };
    expect(earn(0, { ...free, tutorMinPayout: null })).toMatchObject({ meetsMinimum: true, minConfirmed: null, tutorPayout: 0, calicoNet: 0 });
    expect(earn(0, { ...free, tutorMinPayout: 80_000 })).toMatchObject({ subsidized: true, tutorPayout: 80_000, calicoNet: -80_000 });
    expect(earn(2, { tutorsUnpaid: true })).toMatchObject({ meetsMinimum: true, minConfirmed: null, tutorPayout: 0 });
  });

  it('the previous rules do not change', () => {
    const amounts = Array(16).fill(40_000);
    const base = { hours: 4, price: 40_000, amounts, wompiCharges: amounts, tutorIds: ['t1'] };
    const share = computeEventEarnings({ ...base, earningsRule: 'MIN_OR_SHARE', held: true });
    expect(share.tutorPayout).toBe(Math.max(240_000, Math.round(share.netCollected * 0.4)));
    expect(computeEventEarnings({ ...base, earningsRule: 'LEGACY', held: true }).tutorPayout).toBe(240_000 + 8 * 28_000);
  });

  it('knows which repasos need 11 students', () => {
    expect(repasoMinStudents({ earningsRule: 'LEVEL_BASED', price: '16350' })).toBe(11);
    expect(repasoMinStudents({ earningsRule: 'LEGACY', price: 40_000 })).toBeNull();
  });
});
