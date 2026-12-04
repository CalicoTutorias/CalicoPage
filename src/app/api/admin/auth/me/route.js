/**
 * GET /api/admin/auth/me
 *
 * Who is signed in to the admin panel. Reads only the panel's own session:
 * being logged into the public site does not count. The role is re-read from
 * the database on every call.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { authenticateAdminSession } from '@/lib/auth/middleware';
import { getAdminSessionUser } from '@/lib/services/admin-auth.service';

export async function GET(request) {
  const auth = await authenticateAdminSession(request);
  if (auth instanceof NextResponse) return auth;

  const result = await getAdminSessionUser(auth.sub);
  if (!result.ok) {
    return NextResponse.json({ success: false, error: result.error }, { status: result.status });
  }

  return NextResponse.json({ success: true, user: result.user });
}
