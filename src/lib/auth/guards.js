import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { authenticateRequest, authenticateAdminSession } from './middleware';
import { rateLimit, getClientIp } from './rateLimit';
import { INTEGRATION_KEY_PREFIX } from '@/shared/integrations/scopes';
import prisma from '../prisma';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Compare digests, so the check takes the same time whatever the input. */
const sameSecret = (provided, expected) => sha256(provided) === sha256(expected);

/**
 * Verify the request carries the correct admin secret header.
 * Requires ADMIN_SECRET env var and `x-admin-secret: <value>` in the request.
 *
 * Reserved for service-to-service / cron-job use. For human admin actions,
 * use {@link requireAdminUser} instead so we get the actor's identity for
 * audit logging.
 *
 * @param {Request} request
 * @returns {true | NextResponse}
 */
export function requireAdminSecret(request) {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) {
    console.error('[requireAdminSecret] ADMIN_SECRET env var is not configured');
    return NextResponse.json({ success: false, error: 'Server misconfiguration' }, { status: 500 });
  }

  const provided = request.headers.get('x-admin-secret');
  if (!provided || !sameSecret(provided, secret)) {
    return NextResponse.json({ success: false, error: 'UNAUTHORIZED' }, { status: 401 });
  }

  return true;
}

/**
 * Verify a Vercel Cron call. Vercel sends `Authorization: Bearer <CRON_SECRET>`
 * when the CRON_SECRET env var is set on the project; it cannot send custom
 * headers, so cron routes use this instead of requireAdminSecret.
 *
 * @param {Request} request
 * @returns {true | NextResponse}
 */
export function requireCronSecret(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('[requireCronSecret] CRON_SECRET env var is not configured');
    return NextResponse.json({ success: false, error: 'Server misconfiguration' }, { status: 500 });
  }

  const provided = request.headers.get('authorization') ?? '';
  if (!sameSecret(provided, `Bearer ${secret}`)) {
    return NextResponse.json({ success: false, error: 'UNAUTHORIZED' }, { status: 401 });
  }

  return true;
}

/** @deprecated Use `requireAdminSecret` (renamed) or `requireAdminUser` (for human admins). */
export const requireAdmin = requireAdminSecret;

/**
 * Whether admin routes demand the admin panel's own session.
 *
 * Off in the monolith, where the panel lives inside the site and shares its
 * session. On in the split API (`ADMIN_SESSION_ONLY=true`, fixed by
 * Back-Calico's next.config.mjs): there, an admin who is logged into the
 * public site but not into the panel gets a 401 from every `/api/admin/*`
 * route, so a session stolen on the public site cannot touch the panel.
 */
export function adminSessionOnly() {
  return process.env.ADMIN_SESSION_ONLY === 'true';
}

/**
 * Authenticate the request AND verify the user has `role = 'ADMIN'` in DB.
 *
 * The role is looked up from the database on every call (NOT trusted from the
 * JWT). This means promoting/demoting an admin via SQL takes effect on the
 * next request without requiring the user to re-login.
 *
 * On success returns the JWT payload extended with the fresh `role`. On
 * failure returns a NextResponse error.
 *
 * Usage:
 * ```js
 * const auth = await requireAdminUser(request);
 * if (auth instanceof NextResponse) return auth;
 * const adminId = auth.sub;
 * ```
 *
 * @param {Request} request
 * @returns {Promise<{ sub: string, email: string, role: string } | NextResponse>}
 */
export async function requireAdminUser(request) {
  const auth = adminSessionOnly()
    ? await authenticateAdminSession(request)
    : await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const user = await prisma.user.findUnique({
    where: { id: auth.sub },
    select: { id: true, email: true, role: true, isActive: true },
  });

  if (!user) {
    return NextResponse.json(
      { success: false, error: 'USER_NOT_FOUND' },
      { status: 401 },
    );
  }

  if (!user.isActive) {
    return NextResponse.json(
      { success: false, error: 'ACCOUNT_DISABLED' },
      { status: 403 },
    );
  }

  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { success: false, error: 'FORBIDDEN' },
      { status: 403 },
    );
  }

  // Stop runaway scripts / flooding: 30 admin requests per minute per user.
  const limited = rateLimit(`admin:${user.id}`, { max: 30, windowMs: 60_000 });
  if (limited) return limited;

  return { ...auth, role: user.role };
}

/** Prefix of personal content-creator tokens (`cct_` + 64 hex chars). */
export const CONTENT_TOKEN_PREFIX = 'cct_';

/** SHA-256 of a token: the only thing stored in `content_creator_tokens`. */
export function hashContentToken(token) {
  return sha256(token);
}

const TOKEN_TOUCH_MS = 60_000; // lastUsedAt se escribe como mucho una vez por minuto

/**
 * Authenticate the local content-creator tool with a personal token
 * (`Authorization: Bearer cct_…`, see prisma/create-content-token.mjs).
 *
 * The token maps to an admin user; like {@link requireAdminUser}, the user's
 * role and status are read from the DB on every call, so demoting or disabling
 * the admin also disables their token. Only /api/content-creator/* uses this:
 * the token opens nothing else.
 *
 * @param {Request} request
 * @returns {Promise<{ sub: string, email: string, name: string, role: string, tokenId: string } | NextResponse>}
 */
export async function requireContentCreator(request) {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token.startsWith(CONTENT_TOKEN_PREFIX)) {
    return NextResponse.json({ success: false, error: 'TOKEN_REQUIRED' }, { status: 401 });
  }

  const row = await prisma.contentCreatorToken.findUnique({
    where: { tokenHash: hashContentToken(token) },
    select: {
      id: true,
      revokedAt: true,
      lastUsedAt: true,
      user: { select: { id: true, email: true, name: true, role: true, isActive: true } },
    },
  });

  if (!row || row.revokedAt) {
    return NextResponse.json({ success: false, error: 'INVALID_TOKEN' }, { status: 401 });
  }
  if (!row.user.isActive) {
    return NextResponse.json({ success: false, error: 'ACCOUNT_DISABLED' }, { status: 403 });
  }
  if (row.user.role !== 'ADMIN') {
    return NextResponse.json({ success: false, error: 'FORBIDDEN' }, { status: 403 });
  }

  const limited = rateLimit(`content-creator:${row.id}`, { max: 120, windowMs: 60_000 });
  if (limited) return limited;

  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > TOKEN_TOUCH_MS) {
    // Best effort: a failed touch must never block the request.
    prisma.contentCreatorToken
      .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
      .catch((err) => console.warn('[requireContentCreator] lastUsedAt:', err.message));
  }

  const { id, email, name, role } = row.user;
  return { sub: id, email, name, role, tokenId: row.id };
}

/** SHA-256 of an integration key: the only thing stored in `integration_keys`. */
export function hashIntegrationKey(key) {
  return sha256(key);
}

/**
 * Authenticate another application by its integration key
 * (`Authorization: Bearer cik_…`, created in the admin panel).
 *
 * Only /api/integrations/* uses this, through `integrationRoute`, which also
 * checks the key's scope. The key opens nothing else: every other guard reads
 * it as an invalid session. It is looked up on every call, so revoking it takes
 * effect on the next request.
 *
 * @param {Request} request
 * @returns {Promise<{ keyId: string, name: string, scopes: string[] } | NextResponse>}
 */
export async function requireIntegrationKey(request) {
  const header = request.headers.get('authorization') || '';
  const key = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!key.startsWith(INTEGRATION_KEY_PREFIX)) {
    return NextResponse.json({ success: false, error: 'KEY_REQUIRED' }, { status: 401 });
  }

  // Per IP and before the lookup, so guessing keys cannot flood the database.
  const flooded = rateLimit(`integration-ip:${getClientIp(request)}`, { max: 120, windowMs: 60_000 });
  if (flooded) return flooded;

  const row = await prisma.integrationKey.findUnique({
    where: { keyHash: hashIntegrationKey(key) },
    select: { id: true, name: true, scopes: true, revokedAt: true, lastUsedAt: true },
  });
  if (!row || row.revokedAt) {
    return NextResponse.json({ success: false, error: 'INVALID_KEY' }, { status: 401 });
  }

  const limited = rateLimit(`integration:${row.id}`, { max: 60, windowMs: 60_000 });
  if (limited) return limited;

  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > TOKEN_TOUCH_MS) {
    // Best effort: a failed touch must never block the request.
    prisma.integrationKey
      .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
      .catch((err) => console.warn('[requireIntegrationKey] lastUsedAt:', err.message));
  }

  return { keyId: row.id, name: row.name, scopes: row.scopes };
}

/**
 * Lightweight role check: does this user have `role = 'ADMIN'` in the DB?
 *
 * Use when a route is owner-scoped but should ALSO allow admins through
 * (e.g. "the tutor themselves OR an admin may read these payments"). Returns
 * a plain boolean — unlike {@link requireAdminUser}, it does not short-circuit
 * with a NextResponse, so the caller can fall back to its own owner check.
 *
 * @param {string} userId
 * @returns {Promise<boolean>}
 */
export async function isAdmin(userId) {
  if (!userId) return false;
  const user = await prisma.user.findUnique({
    where: { id: String(userId) },
    select: { role: true, isActive: true },
  });
  return Boolean(user && user.isActive && user.role === 'ADMIN');
}

/**
 * Is this user an approved, active tutor right now, per the DB? Plain boolean,
 * for routes that serve both roles and must not trust the JWT claim: a token
 * issued before the approval (tokens live for days) still says
 * `isTutorApproved: false`.
 *
 * @param {string} userId
 * @returns {Promise<boolean>}
 */
export async function isApprovedTutor(userId) {
  if (!userId) return false;
  const user = await prisma.user.findUnique({
    where: { id: String(userId) },
    select: { isTutorApproved: true, isActive: true },
  });
  return Boolean(user && user.isActive && user.isTutorApproved);
}

/**
 * Authenticate the request AND verify the user is an approved tutor.
 * Returns the decoded JWT payload on success, or a NextResponse error.
 *
 * `isTutorApproved` and `isActive` are re-read from the DB on every call
 * (NOT trusted from the JWT) so revoking tutor approval or suspending the
 * account takes effect on the very next request, not after the token expires.
 *
 * Usage:
 * ```js
 * const auth = await requireTutor(request);
 * if (auth instanceof NextResponse) return auth;
 * const tutorId = auth.sub;
 * ```
 *
 * @param {Request} request
 * @returns {Promise<object | NextResponse>}
 */
export async function requireTutor(request) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const user = await prisma.user.findUnique({
    where: { id: auth.sub },
    select: { isTutorApproved: true, isActive: true },
  });

  if (!user || !user.isActive) {
    return NextResponse.json(
      { success: false, error: 'ACCOUNT_DISABLED' },
      { status: 403 },
    );
  }

  if (!user.isTutorApproved) {
    return NextResponse.json(
      { success: false, error: 'TUTOR_NOT_APPROVED' },
      { status: 403 },
    );
  }

  return { ...auth, isTutorApproved: user.isTutorApproved };
}
