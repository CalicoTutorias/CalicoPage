/**
 * PUT /api/sessions/:id/materials/rating  The student's 1-5 stars for ALL the
 *   session's study material (F8.8). Calling it again changes them.
 *
 * Body: { rating: 1-5 }. Returns { success, rating }.
 * Auth: authenticateRequest; only a student of the session who can already
 * download the material (review with a comment) may rate, and only when there is
 * material (409 NO_MATERIALS). The user is always auth.sub. 30 calls/min, shared
 * with the other material routes.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import * as sessionMaterialService from '@/lib/services/session-material.service';
import { MATERIAL_RATING_MAX } from '@/shared/materials/material-rating';
import { authenticateActor, invalidInput, materialErrorResponse, readJson, uuidSchema } from '../_shared';

const bodySchema = z.object({ rating: z.number().int().min(1).max(MATERIAL_RATING_MAX) });

export async function PUT(request, { params }) {
  const actor = await authenticateActor(request);
  if (actor instanceof NextResponse) return actor;

  const { id } = await params;
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!uuidSchema.safeParse(id).success || !parsed.success) return invalidInput();

  try {
    const result = await sessionMaterialService.rateMaterials({ sessionId: id, actor, rating: parsed.data.rating });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return materialErrorResponse(err, 'PUT /api/sessions/[id]/materials/rating');
  }
}
