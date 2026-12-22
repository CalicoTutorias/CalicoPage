/**
 * GET /api/admin/packages?status=&search=&limit=&offset= — every prepaid package
 * (the ones bought on the page) with its hours, its money and what an admin can
 * do with it today. status: ACTIVE | CLOSED (none = all). limit 1–100 (25).
 * Manual packages: /api/admin/manual-sessions/packages. Auth: requireAdminUser.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import * as lifecycle from '@/lib/services/package-lifecycle.service';

const querySchema = z.object({
  status: z.enum(['ACTIVE', 'CLOSED']).optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export async function GET(request) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(request.url);
  const query = Object.fromEntries([...searchParams].filter(([, value]) => value !== ''));
  const parsed = querySchema.safeParse(query);
  if (!parsed.success) return NextResponse.json({ success: false, error: 'INVALID_QUERY' }, { status: 400 });

  try {
    return NextResponse.json({ success: true, ...(await lifecycle.listForAdmin(parsed.data)) });
  } catch (err) {
    console.error('[GET /api/admin/packages]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
