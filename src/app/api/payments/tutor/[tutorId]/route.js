/**
 * GET /api/payments/tutor/[tutorId]
 * Get payment history for the authenticated tutor.
 *
 * Auth: Required. The tutor identity comes from the JWT — the [tutorId]
 * path parameter is ignored to prevent IDOR attacks.
 * Only the authenticated tutor can see their own payment records.
 * Admins may access any tutor's payments via the admin API.
 */

import { NextResponse } from 'next/server';
import { withCourseLabels } from '@/lib/repositories/course-label';
import { authenticateRequest } from '@/lib/auth/middleware';
import prisma from '@/lib/prisma';
import { paymentBreakdown } from '@/shared/payments/fees';
import { studentDidNotShow } from '@/shared/sessions/no-show';
import { settlePenalties } from '@/lib/services/no-show-penalty.service';
import { CANCELLATION_RULES, paidFromPackage } from '@/shared/sessions/cancellation';
import { tutorPayoutStateOf } from '@/lib/payments/tutor-payout-state';

export async function GET(request) {
  // 1. Authenticate — identity from JWT only
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const userId = String(auth.sub ?? '').trim();
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    // A pending no-show penalty lowers what one of these payments owes: charge
    // it first, as the tutor home and the admin payouts do.
    const now = new Date();
    await settlePenalties({ tutorId: userId, now });

    // 2. Fetch only this tutor's payments — never use the URL parameter
    const payments = await withCourseLabels(await prisma.payment.findMany({
      where: { tutorId: userId },
      include: {
        student: { select: { id: true, name: true } },
        session: {
          select: {
            id: true,
            status: true,
            cancellationRule: true,
            startTimestamp: true,
            endTimestamp: true,
            course: { select: { id: true, name: true, code: true } },
            noShows: { select: { status: true, absentParty: true } },
          },
        },
        noShowPenalty: { select: { id: true } },
        coupon: { select: { code: true } },
        package: { select: { paidAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    }));

    // `amount` is what the student was charged; `tutorOwed` is the tutor's
    // share stored on the payment when it was created (fees.js tutorOwedFor:
    // 80 % of the base and half of the group surcharge since 2027-1, 85 % of
    // the base before). `groupSurcharge` explains a group payment's blend.
    // `tutorPayoutState` says where the tutor's money stands; the admin's note
    // on the transfer stays out, as in GET /api/payments/[id].
    const formattedPayments = payments.map((p) => {
      const breakdown = paymentBreakdown(p);
      return {
        id: p.id,
        courseId: p.session?.course?.id,
        course: p.session?.course?.name,
        // When the session is given: the day its money counts on, and its hours.
        sessionStart: p.session?.startTimestamp ?? null,
        sessionEnd: p.session?.endTimestamp ?? null,
        sessionStatus: p.session?.status ?? null,
        studentId: p.student?.id,
        studentName: p.student?.name,
        amount: breakdown.amount,
        originalAmount: breakdown.originalAmount,
        discountAmount: breakdown.discountAmount,
        tutorPayoutBase: breakdown.tutorPayoutBase,
        tutorOwed: breakdown.tutorOwed,
        groupSurcharge: Number(p.groupSurcharge ?? 0) || 0,
        noShowPenalty: Boolean(p.noShowPenalty),
        studentNoShow: studentDidNotShow(p.session),
        lateCancellation: p.session?.cancellationRule === CANCELLATION_RULES.LATE,
        couponCode: p.coupon?.code ?? null,
        discountAbsorber: breakdown.discountAbsorber,
        fromPackage: Boolean(p.packageId),
        // An hour of a prepaid package that was lost is paid to the tutor in full.
        prepaidHour: paidFromPackage(p),
        status: p.status ?? 'pending',
        pagado: p.status === 'paid',
        tutorPayoutStatus: p.tutorPayoutStatus,
        tutorPayoutState: tutorPayoutStateOf(p, now),
        tutorPayoutAt: p.tutorPayoutAt,
        createdAt: p.createdAt,
        date_payment: p.createdAt,
        updatedAt: p.updatedAt,
      };
    });

    return NextResponse.json(formattedPayments, {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('[GET /api/payments/tutor] Error:', error.message);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 },
    );
  }
}
