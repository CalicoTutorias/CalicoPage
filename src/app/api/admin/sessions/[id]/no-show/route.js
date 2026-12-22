/**
 * POST /api/admin/sessions/:id/no-show — Decide the open no-show report.
 *
 * Body { outcome, startTimestamp?, note? } — outcome:
 *   studentAbsent    no refund; tutor and Calico split what is left after Wompi
 *   tutorRefund      canceled, charged to the tutor, goes to Dinero → Devoluciones
 *   tutorReschedule  moves to `startTimestamp` with the same payment
 *   dismiss          the session took place
 * Both tutor outcomes charge 30 % commission on that tutor's next session.
 * note: optional, up to 500 chars, only admins see it.
 *
 * Answers { session, calendar?, emailsSent?, emailsFailed?, refundPending? }.
 * Auth: admin user (role read fresh from the DB). Audited as SESSION_NO_SHOW_DECIDE.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import * as noShowService from '@/lib/services/session-no-show.service';
import { NO_SHOW_NOTE_MAX, NO_SHOW_OUTCOMES } from '@/shared/sessions/no-show';
import { detailErrorResponse, invalidInput, uuidSchema } from '../_shared';

const bodySchema = z.object({
  outcome: z.enum(NO_SHOW_OUTCOMES),
  startTimestamp: z.string().datetime().optional(),
  note: z.string().trim().max(NO_SHOW_NOTE_MAX).optional(),
});

export async function POST(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return invalidInput('INVALID_SESSION_ID');

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidInput();
  const { outcome, startTimestamp, note } = parsed.data;

  try {
    const result = await noShowService.decide({
      sessionId: id,
      outcome,
      startTimestamp: startTimestamp ? new Date(startTimestamp) : null,
      note: note || null,
      adminId: auth.sub,
      request,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return detailErrorResponse(err, 'POST /api/admin/sessions/[id]/no-show');
  }
}
