/**
 * PUT /api/sessions/:id/reject — Tutor declines a paid session
 * Body (optional): { reason } — the student reads it.
 *
 * Pressed twice it answers 200 with `changed: false`; 409 when the session
 * already has another state.
 */

import { NextResponse } from 'next/server';
import { requireTutor } from '@/lib/auth/guards';
import * as tutorConfirmationService from '@/lib/services/tutor-confirmation.service';
import { hideOtherEmails } from '@/lib/services/session-privacy';
import { confirmationErrorResponse } from '@/lib/api/tutor-confirmation-response';

export async function PUT(request, { params }) {
  const auth = await requireTutor(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const body = await request.json().catch(() => null);
  try {
    const { session, changed } = await tutorConfirmationService.answer({
      sessionId: id, tutorId: auth.sub, answer: 'decline', channel: 'App', reason: body?.reason,
    });
    return NextResponse.json({ success: true, changed, session: hideOtherEmails(session, auth.sub) });
  } catch (err) {
    return confirmationErrorResponse(err, 'PUT /api/sessions/:id/reject');
  }
}
