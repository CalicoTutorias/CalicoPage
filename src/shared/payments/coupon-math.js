/**
 * Pure coupon math — safe to import from both client and server (no DB).
 *
 * The server resolver (`src/lib/services/coupon.service.js`) decides WHICH
 * coupon applies and whether the student may use it; this module only turns
 * a coupon + list price into the four money figures every payment stores:
 *
 *     originalAmount  = list price (price/hour × hours), integer COP
 *     discountAmount  = what the coupon takes off, capped so the charge never
 *                       drops below MIN_CHARGE_COP (Wompi refuses less) —
 *                       except a 100 % coupon, which takes the whole price
 *     finalAmount     = originalAmount − discountAmount → what Wompi charges;
 *                       0 means a free (courtesy) booking that never goes
 *                       through Wompi at all
 *     tutorPayoutBase = the amount the tutor's share is computed on (fees.js):
 *                         CALICO absorbs the discount → originalAmount
 *                         SHARED with the tutor      → finalAmount
 *                         SPLIT, half each           → originalAmount − half the discount
 *
 * Everything is integer COP. Never re-implement this rounding inline.
 */

import { MIN_CHARGE_COP } from '@/shared/payments/fees';

export { MIN_CHARGE_COP };

export const COUPON_DISCOUNT_TYPES = Object.freeze({ PERCENT: 'PERCENT', FIXED: 'FIXED' });
export const COUPON_ABSORBERS = Object.freeze({ CALICO: 'CALICO', SHARED: 'SHARED', SPLIT: 'SPLIT' });

/**
 * Code of the first-session coupon (10 %, half Calico and half the tutor). An
 * admin creates it like any other coupon; the checkout offers it to a student
 * who can use it, so nobody has to know the code.
 */
export const WELCOME_COUPON_CODE = 'PRIMERA10';

/** Code shape: 3–24 chars, uppercase letters, digits, `-` and `_`. */
export const COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;
export const COUPON_CODE_MAX_LENGTH = 24;

export const PERCENT_MIN = 1;
/**
 * 100 % is the "courtesy" coupon: the booking is free, skips Wompi entirely
 * (it cannot charge 0) and Calico always absorbs it (the tutor is still owed
 * their share of the list price). Anything below 100 % is capped at
 * MIN_CHARGE_COP. Decided 2026-10-11 to recover a lost payment without
 * charging the student twice.
 */
export const PERCENT_MAX = 100;
export const PERCENT_FREE = 100;
export const FIXED_MIN_COP = 1_000;
export const FIXED_MAX_COP = 1_000_000;

/**
 * A RESERVED redemption (created with the payment intent) counts against the
 * coupon's limits only for this long. After that, an abandoned checkout
 * stops holding a slot — no cron needed.
 */
export const COUPON_HOLD_MINUTES = 30;

/** Trim, uppercase and strip inner whitespace. Does NOT validate. */
export function normalizeCouponCode(raw) {
  return String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidCouponCode(code) {
  return typeof code === 'string' && COUPON_CODE_PATTERN.test(code);
}

/** A 100 % percentage coupon: free booking, no Wompi, Calico absorbs. */
export function isFreeCoupon(coupon) {
  return coupon?.discountType === COUPON_DISCOUNT_TYPES.PERCENT
    && Number(coupon?.discountValue) === PERCENT_FREE;
}

/** Pricing that charges nothing (only a 100 % coupon produces it). */
export function isFreePricing(pricing) {
  return Boolean(pricing) && Number(pricing.finalAmount) === 0 && Number(pricing.discountAmount) > 0;
}

/**
 * Range check for the admin form and the API schema.
 * PERCENT: integer 1..100 · FIXED: integer COP 1 000..1 000 000.
 */
export function isValidDiscountValue(discountType, discountValue) {
  const v = Number(discountValue);
  if (!Number.isFinite(v) || !Number.isInteger(v)) return false;
  if (discountType === COUPON_DISCOUNT_TYPES.PERCENT) return v >= PERCENT_MIN && v <= PERCENT_MAX;
  if (discountType === COUPON_DISCOUNT_TYPES.FIXED) return v >= FIXED_MIN_COP && v <= FIXED_MAX_COP;
  return false;
}

function toInt(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : 0;
}

/** Uncapped discount for a list price. 0 when inputs make no sense. */
export function rawCouponDiscount({ discountType, discountValue, originalAmount }) {
  const original = toInt(originalAmount);
  const value = Number(discountValue);
  if (original <= 0 || !Number.isFinite(value) || value <= 0) return 0;
  if (discountType === COUPON_DISCOUNT_TYPES.PERCENT) return Math.round((original * value) / 100);
  if (discountType === COUPON_DISCOUNT_TYPES.FIXED) return Math.round(value);
  return 0;
}

/**
 * Discount capped so the final charge stays ≥ MIN_CHARGE_COP — unless the
 * coupon is 100 %, in which case the whole price comes off and the booking
 * is free (no Wompi transaction).
 *
 * @returns {{ originalAmount: number, discountAmount: number, finalAmount: number,
 *             capped: boolean, applicable: boolean }}
 *   `applicable` is false when the coupon would take nothing off (list price
 *   already at/below the minimum charge, or a zero discount).
 */
export function computeCouponDiscount({ discountType, discountValue, originalAmount }) {
  const original = toInt(originalAmount);
  if (isFreeCoupon({ discountType, discountValue })) {
    return {
      originalAmount: original,
      discountAmount: Math.max(0, original),
      finalAmount: 0,
      capped: false,
      applicable: original > 0,
    };
  }
  const raw = rawCouponDiscount({ discountType, discountValue, originalAmount: original });
  const maxAllowed = original - MIN_CHARGE_COP;
  const discountAmount = Math.max(0, Math.min(raw, maxAllowed));
  return {
    originalAmount: original,
    discountAmount,
    finalAmount: original - discountAmount,
    capped: discountAmount < raw,
    applicable: discountAmount > 0,
  };
}

/** Unknown or missing absorbers count as Calico: the tutor is kept whole. */
function knownAbsorber(absorber) {
  return Object.hasOwn(COUPON_ABSORBERS, absorber ?? '') ? absorber : COUPON_ABSORBERS.CALICO;
}

/** Base for the tutor's share, by who absorbs the discount. */
export function tutorPayoutBaseFor({ absorber, originalAmount, finalAmount }) {
  const original = toInt(originalAmount);
  const final = toInt(finalAmount);
  if (absorber === COUPON_ABSORBERS.SHARED) return final;
  if (absorber === COUPON_ABSORBERS.SPLIT) return original - Math.round((original - final) / 2);
  return original;
}

/**
 * Full pricing for a booking under a coupon.
 *
 * @param {{ coupon: { discountType, discountValue, absorber }, originalAmount: number }} args
 * @returns {{ originalAmount, discountAmount, finalAmount, tutorPayoutBase, absorber, capped, applicable }}
 */
export function applyCoupon({ coupon, originalAmount }) {
  // A free booking is always on Calico: the tutor still earns on the list
  // price (the admin form refuses anything else at 100 %; this is the backstop).
  const absorber = isFreeCoupon(coupon) ? COUPON_ABSORBERS.CALICO : knownAbsorber(coupon?.absorber);
  const d = computeCouponDiscount({
    discountType: coupon?.discountType,
    discountValue: coupon?.discountValue,
    originalAmount,
  });
  return {
    ...d,
    absorber,
    tutorPayoutBase: tutorPayoutBaseFor({
      absorber,
      originalAmount: d.originalAmount,
      finalAmount: d.finalAmount,
    }),
  };
}

/** Pricing for a booking WITHOUT a coupon — same shape, so callers never branch. */
export function noCouponPricing(originalAmount) {
  const original = toInt(originalAmount);
  return {
    originalAmount: original,
    discountAmount: 0,
    finalAmount: original,
    tutorPayoutBase: original,
    absorber: null,
    capped: false,
    applicable: false,
  };
}

/**
 * Add a part of the price the coupon does not touch (the group surcharge) to
 * a pricing computed on the base price. The discount stays what it was; list
 * price, charge and tutor base all grow by the surcharge. A 100 % coupon on a
 * group booking therefore still charges the surcharge through Wompi
 * (`isFreePricing` is false).
 */
export function withSurcharge(pricing, surcharge) {
  const extra = Math.max(0, toInt(surcharge));
  if (extra === 0) return pricing;
  return {
    ...pricing,
    originalAmount: pricing.originalAmount + extra,
    finalAmount: pricing.finalAmount + extra,
    tutorPayoutBase: pricing.tutorPayoutBase + extra,
  };
}

// ─── Payment-intent snapshot ─────────────────────────────────────────────
// The intent metadata (persisted server-side in `payment_intents`) is the
// source of truth the webhook/confirm path reconciles against. Values are
// stored as strings because Wompi metadata is string-typed.

const SNAPSHOT_KEYS = ['couponId', 'couponCode', 'couponAbsorber', 'couponRedemptionId'];

export function buildCouponSnapshot({ coupon, pricing, redemptionId }) {
  return {
    couponId: String(coupon.id),
    couponCode: String(coupon.code),
    couponAbsorber: String(pricing.absorber),
    couponRedemptionId: String(redemptionId ?? ''),
    originalAmount: String(pricing.originalAmount),
    discountAmount: String(pricing.discountAmount),
    tutorPayoutBase: String(pricing.tutorPayoutBase),
  };
}

/**
 * Read the pricing snapshot back from intent metadata.
 * Returns null when the intent carried no coupon (legacy intents included),
 * so callers fall back to "no discount".
 */
export function readCouponSnapshot(metadata) {
  if (!metadata || typeof metadata !== 'object') return null;
  if (!metadata.couponId) return null;
  const snap = {
    couponId: String(metadata.couponId),
    couponCode: String(metadata.couponCode ?? ''),
    absorber: knownAbsorber(metadata.couponAbsorber),
    redemptionId: metadata.couponRedemptionId ? String(metadata.couponRedemptionId) : null,
    originalAmount: toInt(metadata.originalAmount),
    discountAmount: toInt(metadata.discountAmount),
    tutorPayoutBase: toInt(metadata.tutorPayoutBase),
  };
  if (snap.originalAmount <= 0 || snap.discountAmount < 0) return null;
  return snap;
}

export const COUPON_SNAPSHOT_KEYS = Object.freeze(SNAPSHOT_KEYS);
