/**
 * POST /api/packages/checkout — buy a prepaid hours package: checks the tutor
 * and the course, prices it on the server, freezes it in a PaymentIntent and
 * returns the signed Wompi widget parameters. The package is created when Wompi
 * approves the charge (confirm-payment / webhook).
 *
 * Body: { tutorId, courseId, hours, acceptTerms: true }. Any amount is ignored.
 * Auth: authenticateRequest; the buyer is always auth.sub. 10 calls/min.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import { isCourseHiddenFrom } from '@/lib/auth/test-course-access';
import * as academicService from '@/lib/services/academic.service';
import * as packageCheckoutService from '@/lib/services/package-checkout.service';

const bodySchema = z.object({
  tutorId: z.string().min(1).max(64),
  courseId: z.string().min(1).max(64),
  hours: z.number().int(),
  acceptTerms: z.boolean().optional(),
});

const STATUS = {
  COURSE_NOT_FOUND: 404,
  TERMS_NOT_ACCEPTED: 400,
  PACKAGE_INVALID_HOURS: 400,
  NO_PRICE: 400,
  SELF_BOOKING: 409,
  TUTOR_NOT_APPROVED: 409,
  COURSE_NOT_OFFERED: 409,
  PACKAGE_TUTOR_DECLINED: 409,
};

export async function POST(request) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;
  const limited = rateLimit(`packages:${auth.sub}`, { max: 10, windowMs: 60_000 });
  if (limited) return limited;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'INVALID_BODY' }, { status: 400 });

  try {
    // Test courses (TEST123) are only for admins.
    if (await isCourseHiddenFrom(await academicService.getCourseCode(parsed.data.courseId), request)) {
      return NextResponse.json({ success: false, error: 'COURSE_NOT_FOUND' }, { status: 404 });
    }
    const checkout = await packageCheckoutService.startPurchase({ ...parsed.data, studentId: auth.sub });
    return NextResponse.json({ success: true, checkout });
  } catch (err) {
    const status = STATUS[err?.code];
    if (status) return NextResponse.json({ success: false, error: err.code }, { status });
    console.error('[POST /api/packages/checkout]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
