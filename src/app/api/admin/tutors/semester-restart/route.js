/**
 * /api/admin/tutors/semester-restart (plan F9.8)
 *
 * GET  — the last restart, the hours a new one would delete, and which active
 *        tutors still have first steps to do.
 * POST — starts a semester: deletes the published hours of every tutor and
 *        restarts their first steps. Body: { confirm: true }.
 *        409 RESTARTED_RECENTLY within an hour of the previous one.
 *
 * Auth: requireAdminUser. The restart is audit-logged by the service.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import { getSemesterStatus, restartSemester } from '@/lib/services/semester-restart.service';

const bodySchema = z.object({ confirm: z.literal(true) });

const failure = (error, status) => NextResponse.json({ success: false, error }, { status });

export async function GET(request) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  try {
    return NextResponse.json({ success: true, ...(await getSemesterStatus()) });
  } catch (err) {
    console.error('[GET /api/admin/tutors/semester-restart]', err.message);
    return failure('Internal server error', 500);
  }
}

export async function POST(request) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const body = await request.json().catch(() => null);
  if (!bodySchema.safeParse(body).success) return failure('CONFIRMATION_REQUIRED', 400);

  try {
    return NextResponse.json({ success: true, ...(await restartSemester({ adminId: auth.sub, request })) });
  } catch (err) {
    if (err.code === 'RESTARTED_RECENTLY') return failure(err.code, 409);
    console.error('[POST /api/admin/tutors/semester-restart]', err.message);
    return failure('Internal server error', 500);
  }
}
