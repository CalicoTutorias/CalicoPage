/**
 * POST /api/jobs/tutor-timeouts — closes the paid sessions their tutor did not
 * answer in time and tells the students (tutor-timeout.service).
 *
 * Called every 5 minutes by an external scheduler (Google Apps Script) with the
 * `x-admin-secret` header; no body. Vercel Cron cannot: on Hobby it runs once a
 * day. Runs that overlap or repeat are safe.
 *
 * 200 { success: true, expired, notified, reminded, failed, studentHours }
 * Runbook: docs/ops/tutor-timeouts.md
 */

import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { requireAdminSecret } from '@/lib/auth/guards';
import { sweepTutorTimeouts } from '@/lib/services/tutor-timeout.service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request) {
  const guard = requireAdminSecret(request);
  if (guard instanceof NextResponse) return guard;

  try {
    return NextResponse.json({ success: true, ...(await sweepTutorTimeouts()) });
  } catch (err) {
    console.error('[POST /api/jobs/tutor-timeouts]', err);
    Sentry.captureException(err, { tags: { domain: 'sessions', issue_type: 'tutor_timeout_sweep_failed' } });
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
