/**
 * GET /api/admin/tutors/follow-up?period=current|previous|all — Personas →
 * Seguimiento (plan F9.1): rejections and cancellations of each tutor in the
 * semester, read-only, to talk with them when they reach the team's rule.
 * Answers { success, period, thresholds, tutors } (see
 * tutor-follow-up.service.getTutorFollowUp); 400 INVALID_PERIOD otherwise.
 * Auth: admin user.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import * as followUpService from '@/lib/services/tutor-follow-up.service';
import { DEFAULT_FOLLOW_UP_PERIOD } from '@/shared/tutors/follow-up';

export async function GET(request) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const period = new URL(request.url).searchParams.get('period') || DEFAULT_FOLLOW_UP_PERIOD;

  try {
    const report = await followUpService.getTutorFollowUp({ period });
    return NextResponse.json({ success: true, ...report });
  } catch (err) {
    if (err?.code === 'INVALID_PERIOD') {
      return NextResponse.json({ success: false, error: 'INVALID_PERIOD' }, { status: 400 });
    }
    console.error('[GET /api/admin/tutors/follow-up]', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
