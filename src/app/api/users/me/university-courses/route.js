/**
 * GET /api/users/me/university-courses — ids of the courses that tutors of the
 * caller's own university teach today: { success, courseIds }.
 *
 * Apart from GET /api/courses because that answer is cached for everybody.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/middleware';
import * as academicService from '@/lib/services/academic.service';

export async function GET(request) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const courseIds = await academicService.getCourseIdsFromUniversityOf(auth.sub);
    return NextResponse.json({ success: true, courseIds }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[GET /api/users/me/university-courses] Error:', error.message);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
