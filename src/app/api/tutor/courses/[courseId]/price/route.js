/**
 * PUT /api/tutor/courses/[courseId]/price — what the tutor charges per hour
 *
 * Body: { pricePerHour: number|null } — whole COP within the range around the
 * course's recommended price (src/shared/payments/tutor-price.js); null goes
 * back to the recommended price.
 *
 * Auth: requireTutor; the tutor is always auth.sub.
 * Returns: { success, tutorCourse } · 400 invalid body · 404 not in the catalog ·
 *   409 INVALID_STATE (not approved) | NO_PRICE · 422 PRICE_OUT_OF_RANGE (+ range)
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireTutor } from '@/lib/auth/guards';
import * as academicService from '@/lib/services/academic.service';

const bodySchema = z.object({ pricePerHour: z.number().int().positive().nullable() });

const STATUS_BY_CODE = { NOT_FOUND: 404, INVALID_STATE: 409, NO_PRICE: 409, PRICE_OUT_OF_RANGE: 422 };

export async function PUT(request, { params }) {
  const auth = await requireTutor(request);
  if (auth instanceof NextResponse) return auth;

  const { courseId } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: 'Precio inválido', code: 'INVALID_INPUT' }, { status: 400 });
  }

  try {
    const tutorCourse = await academicService.setTutorCoursePrice(auth.sub, courseId, parsed.data.pricePerHour);
    return NextResponse.json({ success: true, tutorCourse });
  } catch (err) {
    const status = STATUS_BY_CODE[err?.code];
    if (status) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code, ...(err.range && { range: err.range }) },
        { status },
      );
    }
    console.error('[PUT /api/tutor/courses/[courseId]/price]:', err?.message);
    return NextResponse.json({ success: false, error: 'Error interno' }, { status: 500 });
  }
}
