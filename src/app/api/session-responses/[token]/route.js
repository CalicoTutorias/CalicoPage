/**
 * The tutor answers a paid session from the link of the email.
 *
 *   GET  /api/session-responses/:token   what the page shows; changes nothing
 *   POST /api/session-responses/:token   { answer: 'confirm'|'decline', reason? }
 *
 * Auth: the signed token of the email (session + tutor, valid until the session
 * starts). Only the POST answers, so a mail client that visits the links does
 * not. An already answered session gives 200 with the state it is in.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { rateLimit, getClientIp } from '@/lib/auth/rateLimit';
import * as tutorConfirmationService from '@/lib/services/tutor-confirmation.service';
import { confirmationErrorResponse } from '@/lib/api/tutor-confirmation-response';

export async function GET(request, { params }) {
  const limited = rateLimit(`session-response-preview:${getClientIp(request)}`, { max: 60, windowMs: 60_000 });
  if (limited) return limited;

  const { token } = await params;
  try {
    return NextResponse.json({ success: true, view: await tutorConfirmationService.previewByToken(token) });
  } catch (err) {
    return confirmationErrorResponse(err, 'GET /api/session-responses/:token');
  }
}

export async function POST(request, { params }) {
  const limited = rateLimit(`session-response:${getClientIp(request)}`, { max: 20, windowMs: 60_000 });
  if (limited) return limited;

  const { token } = await params;
  const body = await request.json().catch(() => null);
  try {
    const result = await tutorConfirmationService.answerByToken(token, { answer: body?.answer, reason: body?.reason });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return confirmationErrorResponse(err, 'POST /api/session-responses/:token');
  }
}
