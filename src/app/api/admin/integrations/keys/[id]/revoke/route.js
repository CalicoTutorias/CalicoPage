/**
 * POST /api/admin/integrations/keys/[id]/revoke — the key stops working on its
 * next request and cannot be restored. Audit-logged by the service.
 *
 * Auth: requireAdminUser.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import * as keyService from '@/lib/services/integration-key.service';
import { invalidKeyId, keyErrorResponse, keyIdSchema } from '../../_shared';

export async function POST(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!keyIdSchema.safeParse(id).success) return invalidKeyId();

  try {
    const key = await keyService.revokeKey({ adminId: auth.sub, id, request });
    return NextResponse.json({ success: true, key });
  } catch (err) {
    return keyErrorResponse(err, 'POST /api/admin/integrations/keys/[id]/revoke');
  }
}
