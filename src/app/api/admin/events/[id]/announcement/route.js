/**
 * /api/admin/events/[id]/announcement — Admin → Eventos → Crear anuncio
 *
 * GET  — facts of the event for the announcement (days, hours, discount…),
 *        default texts, piece slugs, QR link and whether Claude is configured.
 *        No AI call.
 * POST — multipart: `png` (the 1080×1350 image rendered in the admin's
 *        browser) + `data` (JSON: qr, slug, title, caption, alt, pose, copy).
 *        Stores the piece (marketing_pieces + S3 source) and publishes it to
 *        Admin → Posts. 409 CONFLICT if the slug belongs to another piece,
 *        409 INVALID_STATE for a QR on an event nobody can see, 413 over 4 MB.
 *
 * Auth: requireAdminUser. Publishing is audit-logged by the service.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import { isClaudeConfigured } from '@/lib/ai/claude';
import * as announcementService from '@/lib/services/event-announcement.service';
import { eventErrorResponse, eventIdSchema, invalidEventId } from '../../_schemas';

export async function GET(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!eventIdSchema.safeParse(id).success) return invalidEventId();

  try {
    const draft = await announcementService.getAnnouncementDraft(id);
    return NextResponse.json({ success: true, ...draft, aiConfigured: isClaudeConfigured() });
  } catch (err) {
    return eventErrorResponse(err, 'GET /api/admin/events/[id]/announcement');
  }
}

const badRequest = (error) => NextResponse.json({ success: false, error, code: 'VALIDATION_ERROR' }, { status: 400 });

export async function POST(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!eventIdSchema.safeParse(id).success) return invalidEventId();

  let input;
  let png;
  try {
    const form = await request.formData();
    const file = form.get('png');
    input = JSON.parse(String(form.get('data') ?? ''));
    if (!file || typeof file.arrayBuffer !== 'function') return badRequest('Falta la imagen del anuncio');
    if (file.size > announcementService.MAX_PNG_BYTES) {
      return NextResponse.json({ success: false, error: 'La imagen pesa más de 4 MB', code: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
    }
    png = Buffer.from(await file.arrayBuffer());
  } catch {
    return badRequest('Cuerpo inválido: se espera multipart con png y data');
  }

  try {
    const result = await announcementService.publishAnnouncement({
      adminId: auth.sub,
      adminEmail: auth.email,
      eventId: id,
      input,
      png,
      request,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return eventErrorResponse(err, 'POST /api/admin/events/[id]/announcement');
  }
}
