/**
 * GET /api/admin/events/[id]/survey
 *
 * Survey results: response and attendance rates, event and per-tutor averages, comments.
 * ?session=N picks the survey of session N of a multi-day repaso (default 0,
 * the only survey of a one-session event).
 *
 * Auth: requireAdminUser.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import * as eventAdminService from '@/lib/services/event-admin.service';
import { eventErrorResponse, eventIdSchema, invalidEventId } from '../../_schemas';

export async function GET(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!eventIdSchema.safeParse(id).success) return invalidEventId();

  const raw = new URL(request.url).searchParams.get('session') ?? '0';
  if (!/^\d{1,2}$/.test(raw)) {
    return NextResponse.json({ success: false, error: 'Sesión inválida', code: 'VALIDATION_ERROR' }, { status: 400 });
  }

  try {
    const results = await eventAdminService.getSurveyResultsAdmin(id, Number(raw));
    return NextResponse.json({ success: true, results });
  } catch (err) {
    return eventErrorResponse(err, 'GET /api/admin/events/[id]/survey');
  }
}
