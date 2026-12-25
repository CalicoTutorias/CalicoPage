/**
 * GET /api/payments/[id] – Get payment details (its student or its tutor)
 *
 * Read-only on purpose: a payment's status only changes through Wompi's
 * verified transactions and the admin routes, which also move the balances.
 */

import { NextResponse } from 'next/server';
import * as paymentRepo from '@/lib/repositories/payment.repository';
import { authenticateRequest } from '@/lib/auth/middleware';
import { hidePaymentEmails } from '@/lib/services/session-privacy';

export async function GET(request, { params }) {
  try {
    // Verify authentication
    const user = await authenticateRequest(request);
    if (user instanceof NextResponse) return user;

    const resolvedParams = await params;
    const { id } = resolvedParams;

    if (!id) {
      return Response.json(
        { success: false, error: 'Payment ID is required' },
        { status: 400 }
      );
    }

    // Fetch payment (ids are UUIDs — never parseInt them)
    const payment = await paymentRepo.findById(id);
    if (!payment) {
      return Response.json(
        { success: false, error: 'Payment not found' },
        { status: 404 }
      );
    }

    // Verify user is either the student or tutor (JWT identity lives in `sub`, not `id`)
    const isStudent = String(payment.studentId) === String(user.sub);
    const isTutor = String(payment.tutorId) === String(user.sub);
    if (!isStudent && !isTutor) {
      return Response.json(
        { success: false, error: 'Unauthorized' },
        { status: 403 }
      );
    }

    // The tutor-side ledger (payout state, note, base) is not the student's business.
    const {
      tutorPayoutStatus, tutorPayoutAt, tutorPayoutNote, tutorPayoutById, tutorPayoutBase,
      ...shared
    } = payment;
    const safePayment = isTutor
      ? { ...shared, tutorPayoutStatus, tutorPayoutAt, tutorPayoutBase }
      : shared;

    return Response.json(
      {
        success: true,
        payment: hidePaymentEmails(safePayment, String(user.sub)),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[GET /api/payments/[id]]:', error.message);
    return Response.json(
      {
        success: false,
        error: 'Internal server error',
      },
      { status: 500 }
    );
  }
}
