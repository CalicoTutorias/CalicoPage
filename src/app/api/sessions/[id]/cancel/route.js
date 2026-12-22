/**
 * PUT /api/sessions/:id/cancel — The tutor or the student who booked cancels.
 *   Body: { reason, refundMethod?, refundMethodDetails?, expectedRefund?, expectHoursReturned? }
 *   Answers { session, refund: { original, amount, percent, method, fromPackage, hoursReturned }, waitingForRefund }.
 *
 * - Student: until the start. 1 h or more before, 95 % of what they paid goes
 *   back; less than 1 h before, 45 % (shared/sessions/cancellation.js).
 *   `refundMethod` ('llave' with details, 'nequi' or 'use_future_session') only
 *   when there is something to give back. `expectedRefund` is what the screen
 *   showed: if it is less by now, 409 REFUND_CHANGED with the new `refund`.
 * - Tutor: 6 h or more before; everything goes back to the student.
 * - The same call, once the tutor or Calico canceled, is the student saying how
 *   they want the refund (only `refundMethod` and its details).
 *
 * Booked on a prepaid package: no money moves. Its hours return to the package,
 * unless the student cancels in the last hour. With `expectHoursReturned`, 409
 * HOURS_NOT_RETURNED instead of losing them without having been told.
 *
 * Group sessions: among the students, only the one who booked (and paid). A
 * guest gets 403 GUEST_CANNOT_CANCEL and leaves through POST .../leave.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import * as cancellationService from '@/lib/services/session-cancellation.service';

const bodySchema = z.object({
  reason: z.string().max(cancellationService.CANCEL_REASON_MAX).nullish(),
  refundMethod: z.string().max(40).nullish(),
  refundMethodDetails: z.string().max(200).nullish(),
  expectedRefund: z.number().nonnegative().nullish(),
  expectHoursReturned: z.boolean().optional(),
});

export async function PUT(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const { id: sessionId } = await params;
  const body = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) {
    return NextResponse.json({ success: false, error: 'Datos inválidos', code: 'VALIDATION_ERROR' }, { status: 400 });
  }

  try {
    const result = await cancellationService.cancel({ sessionId, userId: auth.sub, ...body.data });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    const known = cancellationService.cancellationErrorOf(err);
    if (known) {
      return NextResponse.json({
        success: false, error: known.message, code: err.code, ...(err.refund != null ? { refund: err.refund } : {}),
      }, { status: known.status });
    }
    console.error('[PUT /api/sessions/[id]/cancel]', { sessionId, err: err?.message });
    return NextResponse.json({ success: false, error: 'No se pudo cancelar la tutoría' }, { status: 500 });
  }
}
