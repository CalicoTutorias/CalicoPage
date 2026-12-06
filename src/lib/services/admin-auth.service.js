/**
 * Admin panel sign-in.
 *
 * The panel is its own site: it has its own login, and that login only opens
 * for accounts with `role = 'ADMIN'`. Anyone else is turned away here, before
 * a session exists, instead of being let in and bounced by every route.
 *
 * Unlike the public login, nothing is ever created or linked here: an admin
 * account exists already or the sign-in fails.
 *
 * Each function resolves to `{ ok: true, user, token }` or
 * `{ ok: false, status, error }`.
 */

import bcrypt from 'bcrypt';
import { signToken } from '@/lib/auth/jwt';
import { ADMIN_TOKEN_AUDIENCE } from '@/lib/auth/middleware';
import { verifyGoogleToken } from '@/lib/services/google-oauth.service';
import * as userRepository from '@/lib/repositories/user.repository';

const fail = (status, error) => ({ ok: false, status, error });

/** What the panel needs to know about who is signed in. Nothing else leaves. */
export function toAdminSessionUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name ?? '',
    role: user.role,
    profilePictureUrl: user.profilePictureUrl ?? null,
  };
}

/**
 * The gate every sign-in passes once the person has proven who they are. The
 * order matters: nothing about an account's role is revealed to someone who
 * has not authenticated as that account.
 */
async function openAdminSession(user) {
  if (!user.isActive) return fail(403, 'ACCOUNT_DISABLED');
  if (user.role !== 'ADMIN') return fail(403, 'NOT_ADMIN');

  try {
    await userRepository.touchLastSeen(user.id);
  } catch (err) {
    console.warn('[admin-auth] touchLastSeen failed:', err?.message);
  }

  return {
    ok: true,
    user: toAdminSessionUser(user),
    token: signToken(user, { audience: ADMIN_TOKEN_AUDIENCE }),
  };
}

/**
 * @param {{ email: string, password: string }} credentials email already normalized
 */
export async function signInWithPassword({ email, password }) {
  const user = await userRepository.findByEmailWithPassword(email);
  // Accounts created with Google have no password: same answer as a wrong one.
  if (!user?.passwordHash) return fail(401, 'INVALID_CREDENTIALS');

  const isValid = await bcrypt.compare(password, user.passwordHash);
  if (!isValid) return fail(401, 'INVALID_CREDENTIALS');

  if (!user.isEmailVerified) return fail(403, 'EMAIL_NOT_VERIFIED');

  return openAdminSession(user);
}

/**
 * @param {string} idToken Google ID token from the browser
 */
export async function signInWithGoogle(idToken) {
  let googleUser;
  try {
    googleUser = await verifyGoogleToken(idToken);
  } catch {
    return fail(401, 'INVALID_GOOGLE_TOKEN');
  }

  // Google vouches for the address, so an existing account with that email is
  // the same person. The account is not modified: linking happens on the
  // public site's login, not here.
  const user =
    (await userRepository.findByGoogleIdWithPassword(googleUser.googleId)) ??
    (await userRepository.findByEmailWithPassword(String(googleUser.email).toLowerCase()));

  // No account behind this Google identity: for the panel that is simply
  // "not an admin". It is never created here.
  if (!user) return fail(403, 'NOT_ADMIN');

  return openAdminSession(user);
}

/**
 * The signed-in admin, re-read from the database. A demoted or disabled
 * account loses the panel on its next request, not when its token expires.
 *
 * @param {string} userId
 */
export async function getAdminSessionUser(userId) {
  const user = await userRepository.findByIdWithPassword(userId);
  if (!user) return fail(401, 'USER_NOT_FOUND');
  if (!user.isActive) return fail(403, 'ACCOUNT_DISABLED');
  if (user.role !== 'ADMIN') return fail(403, 'NOT_ADMIN');
  return { ok: true, user: toAdminSessionUser(user) };
}
