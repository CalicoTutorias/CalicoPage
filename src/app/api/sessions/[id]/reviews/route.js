/**
 * POST /api/sessions/:id/reviews — Create a review for a completed session
 * GET  /api/sessions/:id/reviews — The session's reviews: all of them for its tutor
 *      and admins; only their own for a student (group sessions have several).
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import * as sessionService from '@/lib/services/session.service';
import * as userService from '@/lib/services/user.service';
import * as reviewService from '@/lib/services/review.service';

const createReviewSchema = z.object({
  tutorId: z.union([z.string(), z.number()]).transform(String),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});

export async function POST(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const { id: sessionId } = await params;
  const body = await request.json();
  const parsed = createReviewSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  try {
    const result = await reviewService.createReview(sessionId, auth.sub, parsed.data);

    return NextResponse.json(
      {
        success: true,
        review: result.review,
        updated: result.updated,
      },
      { status: result.updated ? 200 : 201 },
    );
  } catch (err) {
    const statusMap = {
      NOT_FOUND: 404,
      NOT_PARTICIPANT: 403,
      INVALID_TUTOR: 400,
      INVALID_RATING: 400,
      SESSION_NOT_ENDED: 422,
      SESSION_NOT_ELIGIBLE: 422,
    };

    const status = statusMap[err.code];
    if (status) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status },
      );
    }

    // Prisma unique constraint violation (shouldn't happen with new upsert logic)
    if (err.code === 'P2002') {
      return NextResponse.json(
        { success: false, error: 'Ya has calificado a este usuario por esta sesión', code: 'DUPLICATE_REVIEW' },
        { status: 409 },
      );
    }

    throw err;
  }
}

export async function GET(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  const { id: sessionId } = await params;

  // Only the session's tutor, its participant students, or an admin may read.
  let session;
  try {
    session = await sessionService.getSessionById(sessionId);
  } catch (err) {
    if (err.code === 'NOT_FOUND') {
      return NextResponse.json({ success: false, error: 'Session not found' }, { status: 404 });
    }
    throw err;
  }

  const callerId = String(auth.sub ?? '');
  const isTutor = session.tutorId === callerId;
  const isStudent = session.participants?.some((p) => String(p.studentId) === callerId);
  if (!isTutor && !isStudent) {
    // Admin role is read fresh from the DB, not trusted from the JWT.
    const user = await userService.getUserById(callerId);
    if (!user || !user.isActive || user.role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
  }

  const reviews = await reviewService.getSessionReviews(
    sessionId,
    isStudent && !isTutor ? { studentId: callerId } : {},
  );

  return NextResponse.json({ success: true, reviews, count: reviews.length });
}
