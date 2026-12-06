import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { verifyToken } from './jwt';
import prisma from '../prisma';

const COOKIE_NAME = 'calico_auth_token';

/**
 * The admin panel is its own site with its own session: a different cookie
 * holding a token signed for a different audience. The public site's session
 * never opens the panel, and the panel's never logs anyone into the site, even
 * when both run on the same host (localhost in development, where cookies are
 * shared across ports).
 */
export const ADMIN_COOKIE_NAME = 'calico_admin_token';
export const ADMIN_TOKEN_AUDIENCE = 'calico-admin';

/**
 * Sent by the admin panel's proxy on every API call (`x-calico-app: admin`).
 * It only selects WHICH cookie identifies the caller on routes both apps use
 * (`/api/users`, `/api/courses`…); it grants nothing by itself.
 */
export const APP_HEADER = 'x-calico-app';
const ADMIN_APP = 'admin';

function bearerToken(request) {
  const authHeader = request.headers.get('authorization');
  return authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
}

/**
 * Extract the JWT from the request.
 * Priority: Authorization Bearer header → HttpOnly cookie.
 * This dual-source support lets API clients keep using the header while
 * the browser relies on the cookie set at login (XSS-safe).
 *
 * The cookie read depends on who is calling: the admin panel's session cookie
 * for the panel, the site's for everyone else. Never one as a fallback for the
 * other.
 */
function extractToken(request) {
  const bearer = bearerToken(request);
  if (bearer) return bearer;
  const cookie = request.headers.get(APP_HEADER) === ADMIN_APP ? ADMIN_COOKIE_NAME : COOKIE_NAME;
  // Next.js App Router exposes cookies on the request object
  return request.cookies?.get(cookie)?.value ?? null;
}

/**
 * Verify that a freshly-verified JWT payload still reflects the user's
 * current state in the DB: the account must still be active, and the
 * token's `tokenVersion` must match the one currently on the user record.
 * `tokenVersion` is bumped on password change/reset, so this is what makes
 * those flows actually invalidate previously-issued tokens instead of
 * leaving them valid until natural expiry.
 *
 * @returns {Promise<{ error: string, code: string } | null>} null when fresh
 */
async function checkSessionFreshness(payload) {
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { isActive: true, tokenVersion: true },
  });

  if (!user || !user.isActive) {
    return { error: 'Account disabled', code: 'ACCOUNT_DISABLED' };
  }

  const payloadVersion = payload.tokenVersion ?? 0;
  const currentVersion = user.tokenVersion ?? 0;
  if (payloadVersion !== currentVersion) {
    return { error: 'Token revoked', code: 'TOKEN_REVOKED' };
  }

  return null;
}

/**
 * Verify a token and the session behind it, and tag the user in Sentry.
 * @returns {Promise<object | NextResponse>} the JWT payload, or a 401
 */
async function authenticateToken(token) {
  const result = verifyToken(token);

  if (!result.success) {
    return NextResponse.json(
      { error: result.error, code: result.code },
      { status: 401 },
    );
  }

  const staleness = await checkSessionFreshness(result.payload);
  if (staleness) {
    return NextResponse.json(staleness, { status: 401 });
  }

  // Tag authenticated user in Sentry for server-side error context
  Sentry.setUser({
    id: result.payload.sub,
    email: result.payload.email || undefined,
    role: result.payload.role || undefined,
  });

  return result.payload;
}

/**
 * Authenticate an incoming API request.
 *
 * On success, returns the decoded JWT payload.
 * On failure, returns a NextResponse with the appropriate HTTP status.
 */
export async function authenticateRequest(request) {
  const token = extractToken(request);

  if (!token) {
    return NextResponse.json(
      { error: 'Missing or malformed Authorization header' },
      { status: 401 },
    );
  }

  return authenticateToken(token);
}

/**
 * Authenticate a request that must come from the admin panel's own session:
 * the admin cookie (or a Bearer token), signed for the admin audience. The
 * public site's session is not accepted, whoever it belongs to.
 *
 * This proves the session was opened through the admin login; the caller
 * still has to check the role in the DB (see requireAdminUser).
 *
 * @returns {Promise<object | NextResponse>} the JWT payload, or a 401
 */
export async function authenticateAdminSession(request) {
  const required = () =>
    NextResponse.json(
      { success: false, error: 'ADMIN_SESSION_REQUIRED', code: 'ADMIN_SESSION_REQUIRED' },
      { status: 401 },
    );

  const token = bearerToken(request) ?? request.cookies?.get(ADMIN_COOKIE_NAME)?.value ?? null;
  if (!token) return required();

  const payload = await authenticateToken(token);
  if (payload instanceof NextResponse) return payload;
  if (payload.aud !== ADMIN_TOKEN_AUDIENCE) return required();

  return payload;
}

/**
 * Same as authenticateRequest but returns null instead of a 401 response
 * when no token is present or the token is invalid.
 * Used to optionally enrich responses (e.g. personalised tutor pages).
 */
export async function tryAuthenticateRequest(request) {
  const token = extractToken(request);
  if (!token) return null;

  const result = verifyToken(token);
  if (!result.success) return null;

  const staleness = await checkSessionFreshness(result.payload);
  if (staleness) return null;

  Sentry.setUser({
    id: result.payload.sub,
    email: result.payload.email || undefined,
    role: result.payload.role || undefined,
  });

  return result.payload;
}

function buildCookieHeader(name, token, maxAge) {
  const isProduction = process.env.NODE_ENV === 'production';
  const parts = [
    `${name}=${token ?? ''}`,
    `Max-Age=${maxAge}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (isProduction) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Build the Set-Cookie header value for the auth token.
 * Exported so login / google-auth / logout routes stay in sync.
 *
 * @param {string|null} token  JWT to store, or null to clear the cookie.
 * @param {number}      [maxAge]  Seconds. Defaults to 3600 (1 h). Pass 0 to expire immediately.
 */
export function buildAuthCookieHeader(token, maxAge = 3600) {
  return buildCookieHeader(COOKIE_NAME, token, maxAge);
}

/**
 * Same as {@link buildAuthCookieHeader}, for the admin panel's session cookie.
 *
 * @param {string|null} token  JWT signed for ADMIN_TOKEN_AUDIENCE, or null to clear.
 * @param {number}      [maxAge]  Seconds. Pass 0 to expire immediately.
 */
export function buildAdminCookieHeader(token, maxAge = 3600) {
  return buildCookieHeader(ADMIN_COOKIE_NAME, token, maxAge);
}
