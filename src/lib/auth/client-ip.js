/**
 * The visitor's IP, as far as it can be trusted. Used by the rate limiter and
 * the admin audit log.
 *
 * IP EXTRACTION: x-real-ip is read only where the edge overwrites it: on Vercel,
 * or with TRUST_X_REAL_IP=true behind a proxy that sets it (nginx:
 * `proxy_set_header X-Real-IP $remote_addr`). Anywhere else a client can send it.
 * Otherwise the IP comes from X-Forwarded-For, counting from the right the
 * entries our own proxies append (TRUSTED_PROXY_COUNT, default 1): whatever a
 * client prepends to the header stays to the left and is ignored.
 *
 * BEHIND THE FRONT'S PROXY: front and admin are separate deployments that
 * forward `/api/*` here, so the edge headers above may carry the proxy's IP
 * instead of the visitor's (every user would then share one bucket). On the
 * IP-limited routes their proxy sends the visitor's IP in `x-calico-client-ip`
 * together with `x-calico-proxy-secret`; it is trusted only when that secret
 * equals PROXY_SHARED_SECRET. Without the env var the headers are ignored.
 */

import { createHash } from 'crypto';

// Number of our own reverse proxies in front of the app, each appending to
// X-Forwarded-For the address it received the request from.
const TRUSTED_PROXY_COUNT = Math.max(1, parseInt(process.env.TRUSTED_PROXY_COUNT || '1', 10));

const trustsRealIpHeader = () => Boolean(process.env.VERCEL) || process.env.TRUST_X_REAL_IP === 'true';

export const PROXY_SECRET_HEADER = 'x-calico-proxy-secret';
export const PROXY_CLIENT_IP_HEADER = 'x-calico-client-ip';

const digest = (value) => createHash('sha256').update(value).digest('hex');

/**
 * The visitor's IP as reported by our own front/admin proxy, or null when the
 * request does not come from it (no secret configured, missing or wrong).
 * @param {Request} request
 * @returns {string | null}
 */
function trustedProxyClientIp(request) {
  const secret = process.env.PROXY_SHARED_SECRET;
  if (!secret) return null;
  const provided = request.headers.get(PROXY_SECRET_HEADER);
  // Compare digests so the check takes the same time whatever the input.
  if (!provided || digest(provided) !== digest(secret)) return null;
  const ip = request.headers.get(PROXY_CLIENT_IP_HEADER)?.trim();
  return ip || null;
}

/**
 * Return the best-effort client IP, resistant to XFF spoofing.
 * @param {Request} request
 * @returns {string}
 */
export function getClientIp(request) {
  const forwarded = trustedProxyClientIp(request);
  if (forwarded) return forwarded;

  const realIp = trustsRealIpHeader() ? request.headers.get('x-real-ip') : null;
  if (realIp) return realIp.trim();

  // Each proxy appends the address that connected to it, so with one proxy the
  // last entry is the client, with two the one before it, and so on.
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const ips = xff.split(',').map((ip) => ip.trim()).filter(Boolean);
    const idx = Math.max(0, ips.length - TRUSTED_PROXY_COUNT);
    if (ips[idx]) return ips[idx];
  }

  return 'unknown';
}
