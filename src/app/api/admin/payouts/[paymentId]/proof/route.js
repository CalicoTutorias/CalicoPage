/**
 * GET /api/admin/payouts/[paymentId]/proof — short-lived URL of the proof of
 * the transfer that paid this tutoring payment out to its tutor.
 *
 * Auth: requireAdminUser.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import * as payoutsService from '@/lib/services/payouts.service';

const idSchema = z.string().uuid();

export async function GET(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { paymentId } = await params;
  if (!idSchema.safeParse(paymentId).success) {
    return NextResponse.json({ success: false, error: 'INVALID_PAYMENT_ID' }, { status: 400 });
  }

  try {
    const url = await payoutsService.getPayoutProofUrl(paymentId);
    return NextResponse.json({ success: true, url });
  } catch (err) {
    if (err.code === 'NOT_FOUND') {
      return NextResponse.json({ success: false, error: 'NOT_FOUND' }, { status: 404 });
    }
    console.error('[GET /api/admin/payouts/[paymentId]/proof]', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
