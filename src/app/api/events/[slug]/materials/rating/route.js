/**
 * PUT /api/events/[slug]/materials/rating — the registrant's 1-5 stars for ALL
 * the event's study material (F8.8). Calling it again changes them.
 *
 * Body: { rating: 1-5 }. Returns { success, rating }.
 * Auth: authenticateRequest; same gate as the downloads (Confirmed + survey
 * answered, else 403 MATERIALS_LOCKED), and only when there is material
 * (409 NO_MATERIALS). The user is always auth.sub. 20 calls/min.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import * as eventMaterialService from '@/lib/services/event-material.service';
import { MATERIAL_RATING_MAX } from '@/shared/materials/material-rating';
import { eventsErrorResponse, invalidBody, readJsonBody } from '../../../_errors';

const bodySchema = z.object({ rating: z.number().int().min(1).max(MATERIAL_RATING_MAX) });

export async function PUT(request, { params }) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;
  const limited = rateLimit(`material-rating:${auth.sub}`, { max: 20, windowMs: 60_000 });
  if (limited) return limited;

  const { slug } = await params;
  const parsed = bodySchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return invalidBody();

  try {
    const result = await eventMaterialService.rateMaterials({ slug, userId: auth.sub, rating: parsed.data.rating });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return eventsErrorResponse(err, 'PUT /api/events/[slug]/materials/rating');
  }
}
