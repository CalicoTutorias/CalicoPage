/**
 * Fee math for Calico payments.
 *
 * Pricing model:
 *   - Calico's commission: 15% of the gross amount.
 *   - Wompi (payment gateway) charges 2.65% + $700 + IVA per transaction.
 *     IVA in Colombia = 19% on the fee subtotal.
 *   - The tutor receives 85% of the gross amount, regardless of the Wompi fee.
 *   - Calico's NET earning = 15% × gross − wompiFee.
 *   - Manual payments (sessions an admin recorded, settled outside the
 *     platform: `payments.wompi_id IS NULL`) went through no gateway, so they
 *     carry no Wompi fee. Rows say so with `viaWompi: false`.
 *
 * For very small transactions Calico's net can still go negative (the
 * fixed $700 + IVA component of Wompi dominates). The dashboard surfaces
 * this honestly so admins can avoid pricing courses too low; we don't
 * clamp at zero.
 *
 * Single source of truth: any code that needs to compute the tutor's
 * share or Calico's net MUST import the helpers below — never re-implement
 * `* 0.15` or `* 0.85` inline.
 *
 * All inputs/outputs are JS Numbers in COP (centavos NOT used). Inputs may
 * arrive as strings or Decimals from Prisma — `toNumber()` normalises.
 */

export const CALICO_COMMISSION_RATE = 0.15;     // 15%
export const TUTOR_SHARE_RATE       = 0.85;     // 1 - CALICO_COMMISSION_RATE
export const WOMPI_PERCENT          = 0.0265;   // 2.65%
export const WOMPI_FIXED_COP        = 700;      // $700 fixed component
export const IVA_RATE               = 0.19;     // 19% Colombia IVA

/**
 * Smallest amount Wompi accepts per transaction (aggregator model, COP).
 * Coupons are capped so the final charge never drops below this — see
 * `coupon-math.js`. Source: Wompi help center, "monto mínimo para realizar
 * una transacción".
 */
export const MIN_CHARGE_COP         = 1500;

/**
 * Discounted payments split one gross number into four (see the Payment
 * model): `amount` (charged), `originalAmount` (list price),
 * `discountAmount` and `tutorPayoutBase`. The Wompi fee is charged on
 * `amount`; the tutor's share is computed on `tutorPayoutBase`, which is
 * the list price when Calico absorbs the discount and the charged amount
 * when the discount is shared with the tutor. Every aggregate below accepts
 * either plain amounts (legacy rows, no coupon) or those four fields.
 */

/**
 * Pretty-printed commission percentage for UI copy (e.g. "15%").
 * Reading from this avoids stale strings drifting away from the constant
 * if the rate ever changes again.
 */
export const CALICO_COMMISSION_PCT = `${Math.round(CALICO_COMMISSION_RATE * 100)}%`;
export const TUTOR_SHARE_PCT       = `${Math.round(TUTOR_SHARE_RATE * 100)}%`;

function toNumber(v) {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  // Handles Prisma Decimal (toString) and plain strings.
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Total Wompi fee for a transaction of `amount` COP, including IVA.
 */
export function wompiFee(amount) {
  const gross = toNumber(amount);
  // Nothing charged (free courtesy booking, 100 % coupon) → no gateway
  // transaction → no fee; the fixed component only exists per real charge.
  if (gross <= 0) return 0;
  const subtotal = gross * WOMPI_PERCENT + WOMPI_FIXED_COP;
  return subtotal * (1 + IVA_RATE);
}

/**
 * Calico's net earning for one transaction (can be negative on tiny amounts).
 */
export function calicoNet(amount) {
  const gross = toNumber(amount);
  return gross * CALICO_COMMISSION_RATE - wompiFee(gross);
}

/**
 * What the tutor is owed for one transaction (85% of gross). Independent
 * of the Wompi fee — Calico absorbs the gateway cost out of its own
 * commission.
 */
export function tutorPayout(amount) {
  return toNumber(amount) * TUTOR_SHARE_RATE;
}

/**
 * The tutor's share of a payment with base `tutorPayoutBase`, rounded to the
 * cent: the value written ONCE into `payments.tutor_payout_amount` when the
 * payment is created. Rows already written keep their amount when the rate
 * changes, so read it back with `tutorOwedFor`, never recompute it.
 */
export function tutorPayoutAmount(tutorPayoutBase) {
  return Math.round(toNumber(tutorPayoutBase) * TUTOR_SHARE_RATE * 100) / 100;
}

/**
 * Normalise one payment row (or a bare amount) into the four money fields
 * plus `viaWompi` and `tutorOwed`. Missing breakdown fields default to the
 * no-coupon case, and a missing `viaWompi` to a Wompi charge, so legacy
 * callers that pass plain numbers keep working unchanged. `tutorOwed` is the
 * amount stored on the row (`tutorPayoutAmount`); rows written before that
 * column existed fall back to the share of their base.
 */
function normalizeRow(row) {
  if (row != null && typeof row === 'object') {
    const amount          = toNumber(row.amount);
    const originalAmount  = row.originalAmount  == null ? amount : toNumber(row.originalAmount);
    const tutorPayoutBase = row.tutorPayoutBase == null ? amount : toNumber(row.tutorPayoutBase);
    const discountAmount  = row.discountAmount  == null
      ? Math.max(0, originalAmount - amount)
      : toNumber(row.discountAmount);
    const viaWompi        = row.viaWompi == null ? true : Boolean(row.viaWompi);
    const tutorOwed       = row.tutorPayoutAmount == null
      ? tutorPayout(tutorPayoutBase)
      : toNumber(row.tutorPayoutAmount);
    return { amount, originalAmount, tutorPayoutBase, discountAmount, viaWompi, tutorOwed };
  }
  const amount = toNumber(row);
  return {
    amount, originalAmount: amount, tutorPayoutBase: amount, discountAmount: 0, viaWompi: true,
    tutorOwed: tutorPayout(amount),
  };
}

/**
 * What the tutor is owed for ONE payment row (`{ tutorPayoutAmount,
 * tutorPayoutBase, amount }`): the stored amount, or the share of its base
 * for rows from before `payments.tutor_payout_amount` existed.
 */
export function tutorOwedFor(row) {
  return normalizeRow(row).tutorOwed;
}

/**
 * What the tutor is owed for a GROUP of payments summed in SQL:
 *   stored       = SUM(tutor_payout_amount) of the rows that have it
 *   unstoredBase = SUM(tutor_payout_base) of the rows without it (written
 *                  before the column existed), at today's rate.
 */
export function tutorOwedFromTotals({ stored = 0, unstoredBase = 0 } = {}) {
  return toNumber(stored) + tutorPayout(unstoredBase);
}

/** Gateway fee of one normalised row: none when it never went through Wompi. */
const rowFee = (p) => (p.viaWompi ? wompiFee(p.amount) : 0);

/** Part of a row's discount that Calico ate by keeping the tutor whole. */
function discountAbsorbedByCalico({ amount, tutorPayoutBase, discountAmount }) {
  return Math.max(0, Math.min(discountAmount, tutorPayoutBase - amount));
}

function finalizeAggregate({ gross, listGross, owed, discount, discountCalico, fees, count }) {
  const net  = gross - owed - fees;
  return {
    gross,
    listGross:       Number(listGross.toFixed(2)),
    discountTotal:   Number(discount.toFixed(2)),
    discountCalico:  Number(discountCalico.toFixed(2)),
    discountShared:  Number((discount - discountCalico).toFixed(2)),
    calicoNet:       Number(net.toFixed(2)),
    tutorPayout:     Number(owed.toFixed(2)),
    wompiFeeTotal:   Number(fees.toFixed(2)),
    effectiveMargin: gross > 0 ? net / gross : 0,
    paymentsCount:   count,
  };
}

/**
 * Aggregate breakdown for arrays of payments, useful for the dashboard KPIs.
 * Accepts bare amounts or rows `{ amount, originalAmount, discountAmount,
 * tutorPayoutBase }`. Returns gross (charged), listGross, discount totals
 * (split by who absorbed them), calicoNet, tutorPayout, the Wompi fee total
 * and the implied effective margin.
 */
export function aggregateFinancials(rows = []) {
  let gross = 0;
  let listGross = 0;
  let owed = 0;
  let discount = 0;
  let discountCalico = 0;
  let fees = 0;
  let count = 0;
  for (const r of rows) {
    const p = normalizeRow(r);
    gross          += p.amount;
    listGross      += p.originalAmount;
    owed           += p.tutorOwed;
    discount       += p.discountAmount;
    discountCalico += discountAbsorbedByCalico(p);
    fees           += rowFee(p);
    count          += 1;
  }
  return finalizeAggregate({ gross, listGross, owed, discount, discountCalico, fees, count });
}

/**
 * Per-payment breakdown: what the tutor is owed, the Wompi fee and Calico's
 * net for ONE payment row, plus who absorbed its discount (null without one).
 */
export function paymentBreakdown(payment) {
  const p    = normalizeRow(payment);
  const fee  = rowFee(p);
  const owed = p.tutorOwed;
  const net  = p.amount - owed - fee;
  let discountAbsorber = null;
  if (p.discountAmount > 0) {
    // CALICO: tutor kept whole · SHARED: tutor took it all · MIXED: split
    // (hours packages, src/shared/payments/package-math.js).
    if (p.tutorPayoutBase >= p.originalAmount) discountAbsorber = 'CALICO';
    else if (p.tutorPayoutBase <= p.amount) discountAbsorber = 'SHARED';
    else discountAbsorber = 'MIXED';
  }
  return {
    amount:          p.amount,
    originalAmount:  p.originalAmount,
    discountAmount:  p.discountAmount,
    tutorPayoutBase: p.tutorPayoutBase,
    tutorOwed:       Number(owed.toFixed(2)),
    wompiFee:        Number(fee.toFixed(2)),
    calicoNet:       Number(net.toFixed(2)),
    discountAbsorber,
  };
}

/**
 * Exact aggregate breakdown from a group's gross total and transaction
 * count — without needing the individual amounts.
 *
 * The Wompi fee is linear in (gross, count):
 *   Σ wompiFee = (WOMPI_PERCENT·gross + WOMPI_FIXED_COP·count) · (1 + IVA_RATE)
 * so SUM(amount) + COUNT(*) from a SQL GROUP BY are enough to compute the
 * exact Calico net. Prefer this over `aggregateFinancials` whenever the DB
 * already aggregated the rows (per-course/per-month series), so we don't
 * have to ship every amount back to Node. Same return shape as
 * `aggregateFinancials`.
 *
 * Only Wompi charges carry the fee: pass `wompiGross` / `wompiCount` (the
 * SUM / COUNT over rows with a Wompi transaction and amount > 0) when the
 * group mixes in manual payments. Omitted, every row counts as a Wompi
 * charge (legacy behaviour).
 *
 * `tutorOwed` is what the tutor is owed for the group (SQL callers: the
 * stored amounts via `tutorOwedFromTotals`). Omitted, it is the share of
 * `tutorBase` at today's rate (legacy callers).
 *
 * @param {{ gross?: number|string, count?: number|string }} totals
 */
export function aggregateFinancialsFromTotals({
  gross = 0,
  count = 0,
  tutorBase,       // SUM(tutor_payout_base); defaults to gross (no coupons)
  tutorOwed,       // what the tutor is owed; defaults to the share of tutorBase
  listGross,       // SUM(original_amount);   defaults to gross (no coupons)
  discountCalico,  // SUM(tutor_payout_base − amount); derived when omitted
  wompiGross,      // SUM(amount) of Wompi charges;  defaults to gross
  wompiCount,      // COUNT of Wompi charges;        defaults to count
} = {}) {
  const g    = toNumber(gross);
  const n    = toNumber(count);
  const base = tutorBase == null ? g : toNumber(tutorBase);
  const owed = tutorOwed == null ? tutorPayout(base) : toNumber(tutorOwed);
  const list = listGross == null ? g : toNumber(listGross);
  const discount = Math.max(0, list - g);
  const dCalico  = discountCalico == null
    ? Math.max(0, Math.min(discount, base - g))
    : toNumber(discountCalico);
  const wg   = wompiGross == null ? g : toNumber(wompiGross);
  const wn   = wompiCount == null ? n : toNumber(wompiCount);
  const fees = (wg * WOMPI_PERCENT + WOMPI_FIXED_COP * wn) * (1 + IVA_RATE);
  return finalizeAggregate({
    gross: g, listGross: list, owed, discount, discountCalico: dCalico, fees, count: n,
  });
}

/**
 * Minimum gross price at which Calico's net on a single transaction stops
 * being negative (break-even). Below this, the fixed $700 + IVA Wompi
 * component eats the whole commission. Used by the admin profitability
 * view to flag courses priced too low.
 *
 *   0 = CALICO_COMMISSION_RATE·p − (WOMPI_PERCENT·p + WOMPI_FIXED_COP)·(1 + IVA_RATE)
 *
 * @returns {number} break-even price in COP (≈ 7 032 at current rates)
 */
export function breakEvenPrice() {
  const fixed = WOMPI_FIXED_COP * (1 + IVA_RATE);
  const rate  = CALICO_COMMISSION_RATE - WOMPI_PERCENT * (1 + IVA_RATE);
  return rate > 0 ? fixed / rate : Infinity;
}

/**
 * Calico's net for an EVENT charge. Event tutors are paid outside the 85/15
 * split (recorded as EventTutorPayout), so the whole gross minus the gateway
 * fee stays with Calico.
 */
export function eventCalicoNet(amount) {
  const gross = toNumber(amount);
  return gross - wompiFee(gross);
}

/**
 * Money summary for one event's admin view.
 *   gross          = Σ amount of payments we keep (refundStatus None)
 *   wompiFees      = Σ Wompi fee over EVERY payment (fees are lost on refunds too)
 *   refundsPending = Σ amount with refundStatus Pending
 *   refunded       = Σ refunded with refundStatus Refunded (refundAmount when the
 *                    refund was partial; what was kept of it counts in gross)
 *   tutorPayouts   = Σ manual tutor payouts
 *   net            = gross − wompiFees − tutorPayouts
 * All rounded to integer COP.
 */
export function eventPaymentTotals(payments = [], tutorPayouts = []) {
  let gross = 0;
  let fees = 0;
  let refundsPending = 0;
  let refunded = 0;
  for (const p of payments) {
    const amount = toNumber(p.amount);
    fees += wompiFee(amount);
    if (p.refundStatus === 'Pending') refundsPending += amount;
    else if (p.refundStatus === 'Refunded') {
      const back = p.refundAmount == null ? amount : Math.min(amount, toNumber(p.refundAmount));
      refunded += back;
      gross += amount - back;
    } else gross += amount;
  }
  const payoutTotal = tutorPayouts.reduce((sum, t) => sum + toNumber(t.amount), 0);
  const round = (n) => Math.round(n);
  return {
    gross: round(gross),
    wompiFees: round(fees),
    refundsPending: round(refundsPending),
    refunded: round(refunded),
    tutorPayouts: round(payoutTotal),
    net: round(gross) - round(fees) - round(payoutTotal),
  };
}
