/**
 * PUT /api/sessions/:id/accept — Tutor confirms a paid session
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

  try {
    const { session, changed } = await tutorConfirmationService.answer({
      sessionId: id, tutorId: auth.sub, answer: 'confirm', channel: 'App',
    });
    return NextResponse.json({ success: true, changed, session: hideOtherEmails(session, auth.sub) });
  } catch (err) {
    return confirmationErrorResponse(err, 'PUT /api/sessions/:id/accept');
  }
}
