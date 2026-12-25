/**
 * POST /api/auth/logout
 * Ends the session: revokes the user's tokens and clears the HttpOnly cookie.
 *
 * A JWT cannot be cancelled one by one, so this closes the user's sessions on
 * every device; a token copied from this browser stops working too. Safe to
 * call when already logged out.
 */

import { NextResponse } from 'next/server';
import { buildAuthCookieHeader, tryAuthenticateRequest } from '@/lib/auth/middleware';
import { revokeSessions } from '@/lib/services/user.service';

export async function POST(request) {
  let response;
  try {
    const auth = await tryAuthenticateRequest(request);
    if (auth) await revokeSessions(auth.sub);
    response = NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error in POST /api/auth/logout:', error);
    response = NextResponse.json({ success: false, error: 'SESSION_NOT_REVOKED' }, { status: 500 });
  }
  // The browser forgets the session either way.
  response.headers.set('Set-Cookie', buildAuthCookieHeader(null, 0));
  return response;
}
