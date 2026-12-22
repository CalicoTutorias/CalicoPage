/**
 * POST /api/admin/packages/[id]/refund — Calico closes a prepaid package and gives back every hour left (the tutor cannot go on).
 *
 * Body: { reason }. The booked sessions must be canceled first
 * (409 PACKAGE_HAS_SESSIONS). Auth: requireAdminUser.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import * as lifecycle from '@/lib/services/package-lifecycle.service';

const bodySchema = z.object({ reason: z.string().trim().min(1).max(500) });

export async function POST(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'INVALID_BODY' }, { status: 400 });

  try {
    const pkg = await lifecycle.refundByCalico({ packageId: id, adminId: auth.sub, request, ...parsed.data });
    return NextResponse.json({ success: true, package: pkg });
  } catch (err) {
    const status = lifecycle.PACKAGE_ERROR_STATUS[err?.code];
    if (status) return NextResponse.json({ success: false, error: err.code }, { status });
    console.error('[POST /api/admin/packages/[id]/refund]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
