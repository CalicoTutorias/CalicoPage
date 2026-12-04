/**
 * Shared by the admin panel's sign-in routes (/api/admin/auth/*).
 */

import { NextResponse } from 'next/server';
import { tokenMaxAgeSeconds } from '@/lib/auth/jwt';
import { buildAdminCookieHeader } from '@/lib/auth/middleware';
import { rateLimit, getClientIp } from '@/lib/auth/rateLimit';

/** One bucket per visitor for every way of signing in to the panel. */
export function limitAdminSignIn(request) {
  return rateLimit(`admin-login:${getClientIp(request)}`, { max: 10, windowMs: 15 * 60_000 });
}

/**
 * Turn a sign-in result into the HTTP response. The token travels only in the
 * HttpOnly cookie: unlike the public login, it is never in the body.
 */
export function signInResponse(result) {
  if (!result.ok) {
    return NextResponse.json({ success: false, error: result.error }, { status: result.status });
  }
  const response = NextResponse.json({ success: true, user: result.user });
  response.headers.set('Set-Cookie', buildAdminCookieHeader(result.token, tokenMaxAgeSeconds()));
  return response;
}
