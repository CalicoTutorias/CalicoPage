/**
 * GET /api/admin/tutors/:userId/grades — signed URL (5 min) of the grades in
 * the person's last tutor application. 404 when it has none.
 *
 * Auth: requireAdminUser.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import { getGradesUrl } from '@/lib/services/tutor-grades.service';

export async function GET(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;
  const { userId } = await params;
  try {
    const url = await getGradesUrl(userId);
    if (!url) return NextResponse.json({ success: false, error: 'GRADES_NOT_FOUND' }, { status: 404 });
    return NextResponse.json({ success: true, url });
  } catch (err) {
    console.error('[GET /api/admin/tutors/[userId]/grades]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
