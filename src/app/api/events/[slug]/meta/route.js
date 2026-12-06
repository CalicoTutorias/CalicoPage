/**
 * GET /api/events/[slug]/meta — título, descripción corta y portada de un
 * evento publicado, para las etiquetas de la página (vista previa del enlace en
 * WhatsApp e Instagram). Lo pide el servidor del front, no el navegador.
 * Público e igual para todos: la CDN lo sirve 5 min.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { publicCacheHeaders } from '@/lib/http/cache-headers';
import * as eventService from '@/lib/services/event.service';
import { eventsErrorResponse } from '../../_errors';

export async function GET(_request, { params }) {
  const { slug } = await params;
  try {
    const meta = await eventService.getEventMetaForPage(slug);
    if (!meta) {
      return NextResponse.json({ success: false, error: 'EVENT_NOT_FOUND' }, { status: 404 });
    }
    return NextResponse.json({ success: true, meta }, { headers: publicCacheHeaders(300) });
  } catch (err) {
    return eventsErrorResponse(err, 'GET /api/events/[slug]/meta');
  }
}
