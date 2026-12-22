/**
 * GET  /api/admin/packages/[id]/tutor — the other tutors of the course: `{ candidates: [{ id, name, email, acceptsPackages }] }`.
 * POST /api/admin/packages/[id]/tutor — the hours left of a prepaid package go to another tutor of the course.
 *
 * Body: { tutorId }. The booked sessions must be canceled first
 * (409 PACKAGE_HAS_SESSIONS). Auth: requireAdminUser.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import * as lifecycle from '@/lib/services/package-lifecycle.service';

const bodySchema = z.object({ tutorId: z.string().trim().min(1).max(100) });

function failed(err, method) {
  const status = lifecycle.PACKAGE_ERROR_STATUS[err?.code];
  if (status) return NextResponse.json({ success: false, error: err.code }, { status });
  console.error(`[${method} /api/admin/packages/[id]/tutor]`, err?.message);
  return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
}

export async function GET(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  try {
    return NextResponse.json({ success: true, candidates: await lifecycle.listTutorCandidates(id) });
  } catch (err) {
    return failed(err, 'GET');
  }
}

export async function POST(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'INVALID_BODY' }, { status: 400 });

  try {
    const pkg = await lifecycle.changeTutor({ packageId: id, adminId: auth.sub, request, ...parsed.data });
    return NextResponse.json({ success: true, package: pkg });
  } catch (err) {
    return failed(err, 'POST');
  }
}
