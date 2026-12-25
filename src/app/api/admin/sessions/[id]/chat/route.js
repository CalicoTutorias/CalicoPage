/**
 * GET /api/admin/sessions/:id/chat — The whole chat of a session, open or closed:
 * { deletesAt, messages: [{ id, body, senderName, fromTutor, flags, createdAt, reviewedAt, reviewedBy }] }.
 *
 * Auth: admin user (role read fresh from the DB).
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import * as chatService from '@/lib/services/session-chat.service';
import { detailErrorResponse, invalidInput, uuidSchema } from '../_shared';

export async function GET(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return invalidInput('INVALID_SESSION_ID');

  try {
    const chat = await chatService.getForAdmin(id);
    return NextResponse.json({ success: true, ...chat }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return detailErrorResponse(err, 'GET /api/admin/sessions/[id]/chat');
  }
}
