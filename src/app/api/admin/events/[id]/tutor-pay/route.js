/**
 * PATCH /api/admin/events/[id]/tutor-pay — what the tutors of a repaso are paid:
 * `{ tutorMinPayout, tutorsUnpaid }`. Unlike the general PATCH, it also works
 * on a repaso that already finished and touches nothing else (no Meet, no
 * emails): it is how a payment agreed outside the default rule is corrected.
 *
 * Returns the event. Auth: requireAdminUser. Audit-logged by the service.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import * as eventAdminService from '@/lib/services/event-admin.service';
import {
  eventErrorResponse, eventIdSchema, invalidBody, invalidEventId, tutorPaySchema,
} from '../../_schemas';

export async function PATCH(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!eventIdSchema.safeParse(id).success) return invalidEventId();

  let rawBody;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Cuerpo JSON inválido' }, { status: 400 });
  }

  const parsed = tutorPaySchema.safeParse(rawBody);
  if (!parsed.success) return invalidBody(parsed);

  try {
    const event = await eventAdminService.updateTutorPay({
      adminId: auth.sub,
      id,
      data: parsed.data,
      request,
    });
    return NextResponse.json({ success: true, event });
  } catch (err) {
    return eventErrorResponse(err, 'PATCH /api/admin/events/[id]/tutor-pay');
  }
}
