/**
 * Shared answer for the routes of the tutor's confirmation: a coded refusal of
 * tutor-confirmation.service or session-rebook.service becomes its 4xx with its
 * `code` (the UI translates it); anything else is logged and answered as an
 * opaque 500.
 */

import { NextResponse } from 'next/server';
import { tutorConfirmationErrorOf } from '../services/tutor-confirmation.service';
import { rebookErrorOf } from '../services/session-rebook.service';

export function confirmationErrorResponse(err, tag) {
  const known = tutorConfirmationErrorOf(err) ?? rebookErrorOf(err);
  if (known) {
    return NextResponse.json(
      {
        success: false,
        code: err.code,
        error: known.message,
        ...(err.status ? { sessionStatus: err.status } : {}),
        ...(err.rebookedToId ? { rebookedToId: err.rebookedToId } : {}),
      },
      { status: known.status },
    );
  }
  console.error(`[${tag}]`, err?.message);
  return NextResponse.json({ success: false, code: 'INTERNAL_ERROR', error: 'INTERNAL_ERROR' }, { status: 500 });
}
