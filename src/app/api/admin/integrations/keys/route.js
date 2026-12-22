/**
 * /api/admin/integrations/keys
 *
 * GET  — every integration key, newest first (never the key itself).
 * POST — create one: { name, scopes }. The response carries `secret`, the only
 *        time the key can be read. Audit-logged by the service.
 *
 * Auth: requireAdminUser on both verbs.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminUser } from '@/lib/auth/guards';
import * as keyService from '@/lib/services/integration-key.service';
import { INTEGRATION_SCOPES } from '@/shared/integrations/scopes';
import { keyErrorResponse } from './_shared';

const createSchema = z.strictObject({
  name: z.string().trim().min(2).max(80),
  scopes: z.array(z.enum(INTEGRATION_SCOPES)).min(1).max(INTEGRATION_SCOPES.length),
});

export async function GET(request) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  try {
    return NextResponse.json({ success: true, keys: await keyService.listKeys() });
  } catch (err) {
    return keyErrorResponse(err, 'GET /api/admin/integrations/keys');
  }
}

export async function POST(request) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: 'INVALID_INPUT' }, { status: 400 });
  }

  try {
    const created = await keyService.createKey({ adminId: auth.sub, ...parsed.data, request });
    return NextResponse.json(
      { success: true, ...created },
      { status: 201, headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    return keyErrorResponse(err, 'POST /api/admin/integrations/keys');
  }
}
