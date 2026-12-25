/**
 * POST /api/admin/sessions/:id/chat/review — Mark the chat's alerts as reviewed.
 *
 * Body { until } — createdAt of the last message the admin saw, so an alert that
 * arrived meanwhile keeps waiting. Answers the chat again plus `reviewed`.
 * Auth: admin user (role read fresh from the DB). Audited as SESSION_CHAT_REVIEW.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import * as chatService from '@/lib/services/session-chat.service';
import { detailErrorResponse, invalidInput, uuidSchema } from '../../_shared';

const bodySchema = z.object({ until: z.string().datetime() });

export async function POST(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return invalidInput('INVALID_SESSION_ID');
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidInput();

  try {
    const chat = await chatService.review({ sessionId: id, adminId: auth.sub, until: new Date(parsed.data.until), request });
    return NextResponse.json({ success: true, ...chat });
  } catch (err) {
    return detailErrorResponse(err, 'POST /api/admin/sessions/[id]/chat/review');
  }
}
