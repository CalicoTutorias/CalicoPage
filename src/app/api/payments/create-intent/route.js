/**
 * POST /api/payments/create-intent
 * Create a payment intent in Wompi for booking a tutoring session
 *
 * Body:
 *   studentId: number
 *   tutorId: number
 *   courseId: string (UUID)
 *   amount: number (COP)
 *   durationMinutes: number
 *   startTimestamp: ISO string
 *   endTimestamp: ISO string
 *   topicsToReview: string (required — what the student wants to review)
 *   attachments: { s3Key, fileName, fileSize, mimeType }[] (optional)
 *   couponCode: string (optional) — the ONLY coupon input. Discount, final
 *     amount and tutor payout base are computed server-side (coupon.service),
 *     a RESERVED redemption holds the slot, and the breakdown is frozen into
 *     the intent metadata for reconciliation. Any client-sent discount is ignored.
 *     A 100 % (courtesy) coupon leaves nothing to charge: no Wompi intent is
 *     created, the session is booked right here and the response carries
 *     `{ free: true, session }` instead of a widget payload.
 *
 *   groupSize: number (optional, 1–6, default 1) — people in the session,
 *     counting the student who books. Each extra person adds 10 % of the price
 *     per hour, per hour (group-session.js); the tutor's cap is enforced before
 *     charging.
 *   inviteEmails: string[] (optional) — guests to invite once the booking is
 *     paid, at most groupSize − 1. They can also be added later from the session.
 *
 * Attachments are already uploaded to S3 (presigned PUT) by the client before
 * this call. Their metadata travels in the Wompi payment intent metadata so
 * that, once the payment is confirmed, bookPaidSession can register them
 * against the newly-created session. If this list is dropped here the files
 * stay orphaned in S3 and never show up on the session.
 */

import { NextResponse } from 'next/server';
import * as WompiService from '@/lib/services/wompi.service';
import * as couponService from '@/lib/services/coupon.service';
import * as sessionCheckout from '@/lib/services/session-checkout.service';
import * as sessionService from '@/lib/services/session.service';
import { BOOKING_REFUSAL_CODES, isBookingRefusal } from '@/lib/payments/booking-refusals';
import { authenticateRequest } from '@/lib/auth/middleware';
import { BOOKING_TOPICS_MAX, ownsBookingAttachments, sanitizeBookingAttachments } from '@/lib/http/booking-input';
import { resolveSessionAmount } from '@/lib/payments/pricing';
import { noCouponPricing, withSurcharge, isFreePricing, COUPON_CODE_MAX_LENGTH } from '@/shared/payments/coupon-math';
import { GROUP_MAX_SIZE, cleanInviteEmails } from '@/shared/sessions/group-session';
import { isCourseHiddenFrom } from '@/lib/auth/test-course-access';
import * as academicService from '@/lib/services/academic.service';
import * as userRepo from '@/lib/repositories/user.repository';

/** Booking refusals a free checkout reports to the student (409) instead of 500. */
const FREE_BOOKING_REFUSALS = new Set([...BOOKING_REFUSAL_CODES, 'COUPON_LIMIT_EXCEEDED']);

export async function POST(request) {
  try {
    // Verify authentication
    const auth = await authenticateRequest(request);
    if (auth instanceof Response || auth instanceof NextResponse) return auth;

    const authenticatedStudentId = String(auth.sub ?? '').trim();
    if (!authenticatedStudentId) {
      return Response.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Parse request body. NOTE: any client-supplied `amount` is intentionally
    // ignored — the charge is computed server-side from the tutor's
    // price per hour in the course × session length (see resolveSessionAmount below), so
    // the price is authoritative and cannot be tampered with from the browser.
    const body = await request.json();
    const {
      tutorId,
      courseId,
      startTimestamp,
      endTimestamp,
      topicsToReview,
      attachments,
    } = body;

    // Keep only the fields the registration step needs, capped at 5 files,
    // so we don't bloat the Wompi metadata with arbitrary client input.
    const sanitizedAttachments = sanitizeBookingAttachments(attachments);
    if (!ownsBookingAttachments(sanitizedAttachments, authenticatedStudentId)) {
      return Response.json({ success: false, error: 'ATTACHMENT_INVALID' }, { status: 400 });
    }

    // Always use the authenticated user's ID as studentId — never trust user input
    const studentId = authenticatedStudentId;

    // Validate required fields (amount is derived server-side, not required here)
    if (!studentId || !tutorId || !courseId) {
      return Response.json(
        {
          success: false,
          error: 'Missing required fields: studentId, tutorId, courseId',
        },
        { status: 400 }
      );
    }

    // Validate topicsToReview (required, max 2000 chars)
    if (!topicsToReview || typeof topicsToReview !== 'string' || !topicsToReview.trim()) {
      return Response.json(
        { success: false, error: 'Debes describir qué temas quieres repasar (topicsToReview)' },
        { status: 400 },
      );
    }

    if (topicsToReview.length > BOOKING_TOPICS_MAX) {
      return Response.json(
        { success: false, error: 'La descripción de temas no puede exceder 2000 caracteres' },
        { status: 400 },
      );
    }

    // Group booking: people in the session, counting the one who books.
    const groupSize = body.groupSize == null ? 1 : Number(body.groupSize);
    if (!Number.isInteger(groupSize) || groupSize < 1 || groupSize > GROUP_MAX_SIZE) {
      return Response.json({ success: false, error: 'GROUP_SIZE_INVALID' }, { status: 400 });
    }

    // Validate timestamps
    const start = new Date(startTimestamp);
    const end = new Date(endTimestamp);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return Response.json(
        { success: false, error: 'Invalid timestamps' },
        { status: 400 }
      );
    }

    if (start >= end) {
      return Response.json(
        { success: false, error: 'Start timestamp must be before end timestamp' },
        { status: 400 }
      );
    }

    // Test courses (TEST123) are only for admins, whatever link they come from.
    if (await isCourseHiddenFrom(await academicService.getCourseCode(courseId), request)) {
      return Response.json({ success: false, error: 'Course not found' }, { status: 404 });
    }

    // The slot must be bookable BEFORE the student is charged: fulfilment runs
    // the same rules after Wompi approves, and a refusal there leaves an
    // approved charge with no session (2026-10-17: a :15 slot was charged,
    // then refused with INVALID_TIMES).
    try {
      await sessionService.assertSlotBookable(studentId, { tutorId, courseId, startTimestamp: start, endTimestamp: end, groupSize });
    } catch (err) {
      if (isBookingRefusal(err)) {
        console.warn(`[create-intent] Slot refused before charging (${err.code}): ${err.message}`, {
          tutorId, startTimestamp: start.toISOString(),
        });
        return Response.json({ success: false, error: err.code, message: err.message }, { status: 409 });
      }
      throw err;
    }

    // Guests to invite after the payment. Never the student or the tutor
    // themselves; validated here so a typo is fixed before paying.
    let inviteEmails = [];
    if (groupSize > 1 && body.inviteEmails != null) {
      const [student, tutor] = await Promise.all([userRepo.findById(studentId), userRepo.findById(tutorId)]);
      const cleaned = cleanInviteEmails(body.inviteEmails, {
        maxGuests: groupSize - 1,
        exclude: [student?.email, student?.universityEmail, tutor?.email, tutor?.universityEmail],
      });
      if (cleaned.error) {
        return Response.json({ success: false, error: cleaned.error }, { status: 400 });
      }
      inviteEmails = cleaned.emails;
    }

    // Authoritative price: the tutor's price per hour in the course × session length,
    // plus the group surcharge. Computed from the server-validated timestamps
    // and group size; the client amount is unused. `amount` is the BASE price
    // (what a coupon discounts); the surcharge is added on top, untouched.
    let amount;
    let groupSurcharge;
    let durationMinutes;
    try {
      const priced = await resolveSessionAmount({
        tutorId,
        courseId,
        startTimestamp: start,
        endTimestamp: end,
        groupSize,
      });
      amount = priced.amount;
      groupSurcharge = priced.groupSurcharge ?? 0;
      durationMinutes = Math.round(priced.hours * 60);
    } catch (err) {
      if (err && err.name === 'PricingError') {
        const status = err.code === 'COURSE_NOT_FOUND' ? 404 : 400;
        return Response.json({ success: false, error: err.message }, { status });
      }
      throw err;
    }

    // Optional coupon. The client only sends the code. The reference is
    // minted first because the coupon hold is keyed by it; if the hold cannot
    // be taken (exhausted, expired, already used…) the student gets a 409
    // with the reason and nothing is created.
    const couponCode = typeof body.couponCode === 'string' ? body.couponCode.trim() : '';
    let pricing = withSurcharge(noCouponPricing(amount), groupSurcharge);
    const group = groupSize > 1 ? { groupSize, groupSurcharge, inviteEmails } : null;
    let discount = null;
    let reference;

    if (couponCode) {
      if (couponCode.length > COUPON_CODE_MAX_LENGTH) {
        return Response.json(
          { success: false, error: couponService.COUPON_ERROR.INVALID },
          { status: 400 },
        );
      }
      reference = WompiService.generateReference();
      try {
        const reserved = await couponService.reserveForIntent({
          code: couponCode,
          userId: studentId,
          originalAmount: amount,
          surcharge: groupSurcharge,
          intentReference: reference,
        });
        pricing = reserved.pricing;
        discount = {
          couponId: reserved.coupon.id,
          couponCode: reserved.coupon.code,
          absorber: pricing.absorber,
          redemptionId: reserved.redemptionId,
          originalAmount: pricing.originalAmount,
          discountAmount: pricing.discountAmount,
          tutorPayoutBase: pricing.tutorPayoutBase,
        };
      } catch (err) {
        if (couponService.isCouponError(err)) {
          return Response.json(
            { success: false, error: err.code },
            { status: 409 },
          );
        }
        throw err;
      }
    }

    // 100 % coupon: nothing to charge, so Wompi is never involved. Book now
    // under the hold just reserved; a refused slot releases the hold and is
    // reported to the student like a coupon rejection (409).
    if (discount && isFreePricing(pricing)) {
      let booked;
      try {
        booked = await sessionCheckout.bookFreeSession({
          reference,
          studentId,
          tutorId,
          courseId,
          durationMinutes,
          startTimestamp: start,
          endTimestamp: end,
          topicsToReview: topicsToReview.trim(),
          attachments: sanitizedAttachments,
          discount,
          group,
        });
      } catch (err) {
        await couponService.releaseByReference(reference);
        if (FREE_BOOKING_REFUSALS.has(err?.code)) {
          return Response.json({ success: false, error: err.code }, { status: 409 });
        }
        throw err;
      }

      return Response.json(
        {
          success: true,
          free: true,
          reference,
          session: booked.session,
          payment: { id: booked.payment?.id ?? null, status: booked.payment?.status ?? 'paid' },
          pricing: {
            originalAmount: pricing.originalAmount,
            discountAmount: pricing.discountAmount,
            amount: 0,
            couponCode: discount.couponCode,
          },
        },
        { status: 200 },
      );
    }

    // Create payment intent — signed with the (possibly discounted) total.
    const redirectUrl = `${process.env.NEXT_PUBLIC_APP_URL}/payments/confirm`;
    let intent;
    try {
      intent = await WompiService.createPaymentIntent({
        studentId,
        tutorId,
        courseId,
        amount: pricing.finalAmount,
        durationMinutes,
        startTimestamp: start,
        endTimestamp: end,
        redirectUrl,
        topicsToReview: topicsToReview.trim(),
        attachments: sanitizedAttachments,
        reference,
        discount,
        group,
      });
    } catch (err) {
      // Don't leave a coupon slot held by an intent that never existed.
      if (discount) await couponService.releaseByReference(reference);
      throw err;
    }

    return Response.json(
      {
        success: true,
        intent,
        checkoutUrl: intent.checkoutUrl,
        pricing: {
          originalAmount: pricing.originalAmount,
          discountAmount: pricing.discountAmount,
          amount: pricing.finalAmount,
          couponCode: discount?.couponCode ?? null,
          groupSize,
          groupSurcharge,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[POST /api/payments/create-intent]:', error.message);
    return Response.json(
      {
        success: false,
        error: 'Failed to create payment intent',
      },
      { status: 500 }
    );
  }
}
