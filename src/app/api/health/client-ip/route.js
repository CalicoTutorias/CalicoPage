/**
 * GET /api/health/client-ip — qué IP ve el limitador de intentos para esta
 * petición y por dónde llegó. Sirve para comprobar, después de un despliegue,
 * que detrás del proxy del front la API sigue viendo la IP del visitante y no
 * la del proxy (si no, todos los usuarios comparten un mismo balde).
 *
 * Solo con `x-admin-secret`: expone cabeceras de red, no es para el público.
 */

import { NextResponse } from 'next/server';
import { requireAdminSecret } from '@/lib/auth/guards';
import { getClientIp, PROXY_CLIENT_IP_HEADER, PROXY_SECRET_HEADER } from '@/lib/auth/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = requireAdminSecret(request);
  if (auth instanceof NextResponse) return auth;

  const header = (name) => request.headers.get(name) ?? null;
  return NextResponse.json(
    {
      ok: true,
      clientIp: getClientIp(request),
      proxySecretConfigured: Boolean(process.env.PROXY_SHARED_SECRET),
      proxySecretReceived: header(PROXY_SECRET_HEADER) !== null,
      headers: {
        [PROXY_CLIENT_IP_HEADER]: header(PROXY_CLIENT_IP_HEADER),
        'x-real-ip': header('x-real-ip'),
        'x-forwarded-for': header('x-forwarded-for'),
        'x-forwarded-host': header('x-forwarded-host'),
      },
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
