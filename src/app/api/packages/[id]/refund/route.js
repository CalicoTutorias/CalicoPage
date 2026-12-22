/**
 * POST /api/packages/[id]/refund — the student gives a prepaid package back
 * (100 % in the first 5 business days, 95 % later; only when no hour was used
 * or is booked), or says how they want the
 * refund of one Calico closed.
 *
 * Body: { refundMethod: 'llave'|'nequi', refundMethodDetails }
 * Auth: authenticateRequest; only the student who bought it. 10 calls/min.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import * as lifecycle from '@/lib/services/package-lifecycle.service';

const bodySchema = z.object({
  refundMethod: z.string().max(40).nullish(),
  refundMethodDetails: z.string().max(200).nullish(),
});

export async function POST(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;
  const limited = rateLimit(`packages:refund:${auth.sub}`, { max: 10, windowMs: 60_000 });
  if (limited) return limited;

  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'INVALID_BODY' }, { status: 400 });

  try {
    const pkg = await lifecycle.refundByStudent({ packageId: id, studentId: auth.sub, ...parsed.data });
    return NextResponse.json({ success: true, package: pkg });
  } catch (err) {
    const status = lifecycle.PACKAGE_ERROR_STATUS[err?.code];
    if (status) return NextResponse.json({ success: false, error: err.code }, { status });
    console.error('[POST /api/packages/[id]/refund]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
