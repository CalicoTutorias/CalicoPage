/**
 * GET /api/admin/integrations/keys/[id]/requests — the last 50 requests made
 * with a key: path, query, status, IP and time.
 *
 * Auth: requireAdminUser.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import * as keyService from '@/lib/services/integration-key.service';
import { invalidKeyId, keyErrorResponse, keyIdSchema } from '../../_shared';

export async function GET(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!keyIdSchema.safeParse(id).success) return invalidKeyId();

  try {
    return NextResponse.json({ success: true, requests: await keyService.listRequests(id) });
  } catch (err) {
    return keyErrorResponse(err, 'GET /api/admin/integrations/keys/[id]/requests');
  }
}
