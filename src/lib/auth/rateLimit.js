/**
 * In-memory token-bucket rate limiter.
 *
 * SCOPE: per Node.js process. In a multi-instance / serverless deployment each
 * instance keeps its own counters — a determined attacker distributing requests
 * across cold-starts can exceed the per-process limit. The intended fix is to
 * swap the Map for a shared store (Redis / Upstash). Until then this limiter
 * stops the easy cases: runaway scripts, accidental floods, and single-origin
 * brute-force on a single instance.
 */

import { NextResponse } from 'next/server';

export { getClientIp, PROXY_SECRET_HEADER, PROXY_CLIENT_IP_HEADER } from './client-ip';

const buckets = new Map();

/**
 * Apply a token-bucket rate limit for a given key.
 *
 * Usage:
 * ```js
 * const limited = rateLimit(`login:${getClientIp(request)}`, { max: 10, windowMs: 15 * 60_000 });
 * if (limited) return limited;   // already a NextResponse with 429
 * ```
 *
 * @param {string} key  Composite key (e.g. `login:${ip}`).
 * @param {{ max?: number, windowMs?: number }} [opts]
 *   - max:       max requests per window. Default 30.
 *   - windowMs:  window size in ms. Default 60_000 (1 min).
 * @returns {NextResponse | null}  429 response if exceeded, otherwise null.
 */
export function rateLimit(key, { max = 30, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const entry = buckets.get(key);

  if (!entry || now - entry.start > windowMs) {
    buckets.set(key, { count: 1, start: now, windowMs });
    return null;
  }

  if (entry.count >= max) {
    const retryAfterSec = Math.ceil((entry.start + windowMs - now) / 1000);
    return NextResponse.json(
      {
        success: false,
        error: 'RATE_LIMITED',
        message: `Demasiadas peticiones. Intenta de nuevo en ${retryAfterSec}s.`,
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfterSec),
          'X-RateLimit-Limit': String(max),
          'X-RateLimit-Remaining': '0',
        },
      },
    );
  }

  entry.count += 1;
  return null;
}

// Purge buckets whose own window has passed, so the Map doesn't grow unbounded.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of buckets.entries()) {
    if (now - v.start > v.windowMs) buckets.delete(k);
  }
}, 60_000).unref?.();
