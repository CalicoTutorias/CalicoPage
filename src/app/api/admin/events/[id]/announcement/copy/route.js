/**
 * POST /api/admin/events/[id]/announcement/copy
 *
 * Body: { qr: boolean }. One Claude call that writes the announcement texts
 * (eyebrow, topics, "Tipo parcial" line, caption, alt) from the event. Nothing
 * is stored: the admin reviews and edits before publishing.
 * 503 AI_NOT_CONFIGURED without ANTHROPIC_API_KEY, 502 AI_ERROR, 422 AI_REFUSED.
 *
 * Auth: requireAdminUser (its 30 req/min limit also caps the API spend).
 */

export const dynamic = 'force-dynamic';
// One Claude call at low effort usually takes 5–20 s.
export const maxDuration = 60;

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import * as announcementService from '@/lib/services/event-announcement.service';
import { eventErrorResponse, eventIdSchema, invalidBody, invalidEventId } from '../../../_schemas';

const bodySchema = z.object({ qr: z.boolean().optional().default(true) });

export async function POST(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!eventIdSchema.safeParse(id).success) return invalidEventId();

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return invalidBody(parsed);

  try {
    const result = await announcementService.generateAnnouncementCopy(id, { qr: parsed.data.qr });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return eventErrorResponse(err, 'POST /api/admin/events/[id]/announcement/copy');
  }
}
