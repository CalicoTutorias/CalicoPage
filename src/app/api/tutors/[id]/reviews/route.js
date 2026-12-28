/**
 * GET /api/tutors/:id/reviews
 *
 * Paginated reviews received by a tutor, with optional filtering by course.
 * Powers the reviews section of the tutor detail page.
 *
 * Query params:
 *   - courseId  (optional) — filter to a single course
 *   - from, to  (optional) — Bogotá days 'YYYY-MM-DD' the student rated on, `to` exclusive
 *   - page      (default 1)
 *   - pageSize  (default 10, max 50)
 *   - sort      (default 'recent') — 'recent' | 'highest' | 'lowest'
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import * as reviewService from '@/lib/services/review.service';
import { bogotaDayToInstant, parseDay } from '@/shared/metrics/period';

const VALID_SORTS = new Set(['recent', 'highest', 'lowest']);

export async function GET(request, { params }) {
  const { id } = await params;
  const tutorId = typeof id === 'string' ? id.trim() : String(id);
  if (!tutorId) {
    return NextResponse.json({ success: false, error: 'Tutor ID is required' }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const courseId = searchParams.get('courseId') || null;
  const days = { from: searchParams.get('from'), to: searchParams.get('to') };
  if (Object.values(days).some((day) => day && !parseDay(day))) {
    return NextResponse.json({ success: false, error: 'INVALID_DATE' }, { status: 400 });
  }
  const sortRaw = searchParams.get('sort') || 'recent';
  const sort = VALID_SORTS.has(sortRaw) ? sortRaw : 'recent';

  const pageRaw = parseInt(searchParams.get('page') || '1', 10);
  const pageSizeRaw = parseInt(searchParams.get('pageSize') || '10', 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const pageSize = Math.min(
    50,
    Number.isFinite(pageSizeRaw) && pageSizeRaw > 0 ? pageSizeRaw : 10,
  );

  const offset = (page - 1) * pageSize;

  const { items, total, average } = await reviewService.getReviewsReceivedPaginated(tutorId, {
    courseId,
    from: days.from ? bogotaDayToInstant(days.from) : null,
    to: days.to ? bogotaDayToInstant(days.to) : null,
    limit: pageSize,
    offset,
    sort,
  });

  return NextResponse.json({
    success: true,
    reviews: items,
    average,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      hasMore: offset + items.length < total,
    },
    filter: { courseId, ...days, sort },
  });
}
