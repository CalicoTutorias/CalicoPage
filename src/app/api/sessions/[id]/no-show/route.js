/**
 * GET  /api/sessions/:id/no-show — The no-show report of the session (if any)
 *        and whether the caller can make one: { role, report, canReport, opensAt }.
 * POST /api/sessions/:id/no-show — Report that the other side did not come
 *        { note?: string }
 *
 * Auth: required.
 *  - GET: anyone in the session. The notes never travel: only admins read them.
 *  - POST: the tutor (no student came) or the student who booked (the tutor did
 *    not come); who is missing comes from the caller, never from the body. From
 *    15 minutes after the start until 48 hours after the end.
 *
 * Nothing changes until an admin decides (POST /api/admin/sessions/:id/no-show);
 * meanwhile the tutor's payout is on hold.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import * as noShowService from '@/lib/services/session-no-show.service';
import { NO_SHOW_NOTE_MAX } from '@/shared/sessions/no-show';

const reportSchema = z.object({ note: z.string().max(NO_SHOW_NOTE_MAX * 2).nullish() });

function errorResponse(err, tag) {
  const status = noShowService.NO_SHOW_ERROR_STATUS[err?.code];
  if (status) return NextResponse.json({ success: false, error: err.code }, { status });
  console.error(`[${tag}]`, err?.message);
  return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
}

export async function GET(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  try {
    const result = await noShowService.getForSession({ sessionId: id, userId: String(auth.sub ?? '').trim() });
    return NextResponse.json({ success: true, ...result }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return errorResponse(err, 'GET /api/sessions/:id/no-show');
  }
}

export async function POST(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const userId = String(auth.sub ?? '').trim();
  const limited = rateLimit(`no-show-report:${userId}`, { max: 10, windowMs: 10 * 60_000 });
  if (limited) return limited;

  const { id } = await params;
  const parsed = reportSchema.safeParse(await request.json().catch(() => null) ?? {});
  if (!parsed.success) return NextResponse.json({ success: false, error: 'NOTE_TOO_LONG' }, { status: 400 });

  try {
    const result = await noShowService.report({ sessionId: id, userId, note: parsed.data.note ?? null });
    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (err) {
    return errorResponse(err, 'POST /api/sessions/:id/no-show');
  }
}
