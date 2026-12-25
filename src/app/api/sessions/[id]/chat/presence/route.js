/**
 * DELETE /api/sessions/:id/chat/presence — The caller left the chat page (e.g.
 * to join the Meet): from now on they are told by email. It only touches the
 * caller's own row, so there is nothing to check about the session.
 *
 * Auth: required.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/middleware';
import * as chatService from '@/lib/services/session-chat.service';

export async function DELETE(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  try {
    await chatService.leave({ sessionId: id, userId: String(auth.sub ?? '').trim() });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[DELETE /api/sessions/:id/chat/presence]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
