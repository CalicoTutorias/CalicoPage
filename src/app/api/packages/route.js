/**
 * GET /api/packages — the prepaid packages of the logged-in student: hours
 * left, last day to use them, lengths they can book and refund, if any.
 * Auth: authenticateRequest; always auth.sub.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/middleware';
import * as lifecycle from '@/lib/services/package-lifecycle.service';

export async function GET(request) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json({ success: true, packages: await lifecycle.listForStudent(auth.sub) });
  } catch (err) {
    console.error('[GET /api/packages]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
