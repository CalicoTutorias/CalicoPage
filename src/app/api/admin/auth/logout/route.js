/**
 * POST /api/admin/auth/logout
 *
 * Close the admin panel's session. Clears only the panel's cookie: a session
 * on the public site is a different one and stays open. Safe to call when
 * already signed out.
 */

import { NextResponse } from 'next/server';
import { buildAdminCookieHeader } from '@/lib/auth/middleware';

export async function POST() {
  const response = NextResponse.json({ success: true });
  response.headers.set('Set-Cookie', buildAdminCookieHeader(null, 0));
  return response;
}
