/**
 * Pure session-price math — safe to import from both client and server
 * (no DB/prisma imports). The server resolver lives in `pricing.js`, which
 * re-exports everything here so existing `@/lib/payments/pricing` imports keep
 * working; client components import directly from this file.
 *
 * Prices are **per hour**: each tutor's own price in the course or, when they
 * have none, the recommended one (Course.basePrice) — see tutor-price.js.
 * The charge for a booking is:
 *
 *     amount = pricePerHour(course, tutorPrice) × durationHours(start, end)
 *
 * This is the single source of truth for that calculation — never re-implement
 * `price × hours` inline.
 */

import { tutorPricePerHour } from './tutor-price.js';

const MS_PER_HOUR = 3_600_000;

/** Coded error so the API layer can map pricing failures to 400/404. */
export class PricingError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PricingError';
    this.code = code;
  }
}

/**
 * Authoritative price-per-hour of a tutor in a course (COP). Without
 * `tutorPrice` it is the course's recommended price.
 * Inputs may be Prisma Decimals, so they are coerced to numbers.
 *
 * @throws {PricingError} NO_PRICE when basePrice is not a positive number.
 */
export function pricePerHour(course, tutorPrice = null) {
  const price = tutorPricePerHour({ basePrice: course?.basePrice, tutorPrice });
  if (price === null) {
    throw new PricingError('Course has no valid price', 'NO_PRICE');
  }
  return price;
}

/**
 * Session length in hours (may be fractional, e.g. a 90-min slot = 1.5).
 *
 * @throws {PricingError} BAD_INTERVAL when the interval is not strictly positive.
 */
export function sessionDurationHours(startTimestamp, endTimestamp) {
  const start = startTimestamp instanceof Date ? startTimestamp : new Date(startTimestamp);
  const end = endTimestamp instanceof Date ? endTimestamp : new Date(endTimestamp);
  const ms = end.getTime() - start.getTime();
  if (!Number.isFinite(ms) || ms <= 0) {
    throw new PricingError('Invalid session interval', 'BAD_INTERVAL');
  }
  return ms / MS_PER_HOUR;
}

/**
 * Pure amount calculation: price-per-hour × hours, rounded to the nearest COP.
 * A 2-hour booking of a $40 000/h course costs $80 000.
 */
export function computeSessionAmount({ course, tutorPrice = null, startTimestamp, endTimestamp }) {
  const perHour = pricePerHour(course, tutorPrice);
  const hours = sessionDurationHours(startTimestamp, endTimestamp);
  return Math.round(perHour * hours);
}
