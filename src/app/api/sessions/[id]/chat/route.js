/**
 * GET  /api/sessions/:id/chat — { open, closesAt, messages }. The page asks every
 *        few seconds, which also marks the caller as reading (no email).
 * POST /api/sessions/:id/chat — Send a message { body } (≤ 500 characters).
 *
 * Auth: the tutor or a student of the session; the sender comes from the JWT.
 * Open from the confirmation until 48 hours after the end; closed, it answers
 * { open: false, messages: [] }. Alerts are never told to the sender here.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import * as chatService from '@/lib/services/session-chat.service';
import { CHAT_MESSAGE_MAX } from '@/shared/sessions/session-chat';

const messageSchema = z.object({ body: z.string().max(CHAT_MESSAGE_MAX * 2) });

function errorResponse(err, tag) {
  const status = chatService.CHAT_ERROR_STATUS[err?.code];
  if (status) return NextResponse.json({ success: false, error: err.code }, { status });
  console.error(`[${tag}]`, err?.message);
  return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
}

export async function GET(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const userId = String(auth.sub ?? '').trim();
  const limited = rateLimit(`session-chat-read:${userId}`, { max: 90, windowMs: 60_000 });
  if (limited) return limited;

  const { id } = await params;
  try {
    const result = await chatService.getForSession({ sessionId: id, userId });
    return NextResponse.json({ success: true, ...result }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return errorResponse(err, 'GET /api/sessions/:id/chat');
  }
}

export async function POST(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const userId = String(auth.sub ?? '').trim();
  const limited = rateLimit(`session-chat-send:${userId}`, { max: 20, windowMs: 60_000 });
  if (limited) return limited;

  const { id } = await params;
  const parsed = messageSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const tooLong = parsed.error.issues.some((issue) => issue.code === 'too_big');
    return NextResponse.json({ success: false, error: tooLong ? 'MESSAGE_TOO_LONG' : 'EMPTY_MESSAGE' }, { status: 400 });
  }

  try {
    const result = await chatService.send({ sessionId: id, userId, body: parsed.data.body });
    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (err) {
    return errorResponse(err, 'POST /api/sessions/:id/chat');
  }
}
