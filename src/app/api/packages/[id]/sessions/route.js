/**
 * POST /api/packages/[id]/sessions — book a session on the hours of a prepaid
 * package. Nothing is charged; the tutor and the course are the package's.
 *
 * Body: { startTimestamp, endTimestamp, topicsToReview, attachments? }
 * Auth: authenticateRequest; only the student who bought it. 20 calls/min.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import { BOOKING_TOPICS_MAX, ownsBookingAttachments, sanitizeBookingAttachments } from '@/lib/http/booking-input';
import { isBookingRefusal } from '@/lib/payments/booking-refusals';
import * as packageBookingService from '@/lib/services/package-booking.service';

const bodySchema = z.object({
  startTimestamp: z.string().datetime({ offset: true }),
  endTimestamp: z.string().datetime({ offset: true }),
  topicsToReview: z.string().trim().min(1).max(BOOKING_TOPICS_MAX),
  attachments: z.unknown().optional(),
});

const STATUS = {
  PACKAGE_NOT_FOUND: 404,
  PACKAGE_CLOSED: 409,
  PACKAGE_EXPIRED: 409,
  PACKAGE_HOURS_EXCEEDED: 409,
  PACKAGE_DURATION_NOT_ALLOWED: 409,
  P2034: 409, // still colliding with other bookings after the retries
};

export async function POST(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;
  const limited = rateLimit(`packages:book:${auth.sub}`, { max: 20, windowMs: 60_000 });
  if (limited) return limited;

  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'INVALID_BODY' }, { status: 400 });
  const attachments = sanitizeBookingAttachments(parsed.data.attachments);
  if (!ownsBookingAttachments(attachments, auth.sub)) {
    return NextResponse.json({ success: false, error: 'ATTACHMENT_INVALID' }, { status: 400 });
  }

  try {
    const booking = await packageBookingService.bookWithPackage({
      ...parsed.data,
      attachments,
      packageId: id,
      studentId: auth.sub,
    });
    return NextResponse.json({ success: true, ...booking });
  } catch (err) {
    const status = STATUS[err?.code] ?? (isBookingRefusal(err) ? 409 : null);
    if (status) {
      const error = err.code === 'P2034' ? 'SESSION_CONFLICT' : err.code;
      return NextResponse.json({ success: false, error }, { status });
    }
    console.error('[POST /api/packages/[id]/sessions]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
