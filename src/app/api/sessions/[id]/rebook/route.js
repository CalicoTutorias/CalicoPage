/**
 * Booking again a session its tutor declined, with the payment it already has.
 *
 *   GET  /api/sessions/:id/rebook   tutors and hours the payment covers
 *   POST /api/sessions/:id/rebook   { tutorId, startTimestamp }
 *
 * Auth: only the student who booked it. Length, group and price come from the
 * declined session, never from the body.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import * as sessionRebookService from '@/lib/services/session-rebook.service';
import { confirmationErrorResponse } from '@/lib/api/tutor-confirmation-response';

export async function GET(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  try {
    return NextResponse.json({ success: true, ...(await sessionRebookService.getOptions({ sessionId: id, userId: auth.sub })) });
  } catch (err) {
    return confirmationErrorResponse(err, 'GET /api/sessions/:id/rebook');
  }
}

export async function POST(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;
  const limited = rateLimit(`session-rebook:${auth.sub}`, { max: 10, windowMs: 60_000 });
  if (limited) return limited;

  const { id } = await params;
  const body = await request.json().catch(() => null);
  try {
    const { session } = await sessionRebookService.rebook({
      sessionId: id, userId: auth.sub, tutorId: body?.tutorId, startTimestamp: body?.startTimestamp,
    });
    return NextResponse.json({ success: true, session }, { status: 201 });
  } catch (err) {
    return confirmationErrorResponse(err, 'POST /api/sessions/:id/rebook');
  }
}
