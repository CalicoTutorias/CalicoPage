/**
 * Wrapper for /api/integrations/v1/* route handlers (read-only, GET).
 *
 * - Authenticates the application's key (requireIntegrationKey) and its scope.
 * - Validates the query with `schema`; unknown parameters are a 400, so a typo
 *   in a filter never returns unfiltered data.
 * - Logs every request of a valid key, refused ones included.
 * - Responses are private and never cached.
 */

import { NextResponse } from 'next/server';
import { requireIntegrationKey } from '@/lib/auth/guards';
import { getClientIp } from '@/lib/auth/rateLimit';
import { logRequest } from '@/lib/services/integration-key.service';

const json = (body, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

/**
 * @param {{ scope?: string, schema: import('zod').ZodType }} options  no `scope` = any valid key
 * @param {(ctx: { key: object, query: object }) => Promise<object>} handler  returns the response fields
 */
export function integrationRoute({ scope, schema }, handler) {
  return async (request) => {
    const key = await requireIntegrationKey(request);
    if (key instanceof NextResponse) return key;

    const { pathname, search, searchParams } = new URL(request.url);
    const respond = async () => {
      if (scope && !key.scopes.includes(scope)) {
        return json({ success: false, error: 'SCOPE_REQUIRED', scope }, 403);
      }
      const parsed = schema.safeParse(Object.fromEntries(searchParams));
      if (!parsed.success) {
        const [issue] = parsed.error.issues;
        return json({ success: false, error: 'INVALID_QUERY', field: issue.path.join('.') || null, message: issue.message }, 400);
      }
      try {
        return json({ success: true, ...(await handler({ key, query: parsed.data })) });
      } catch (err) {
        console.error(`[GET ${pathname}]:`, err.message);
        return json({ success: false, error: 'INTERNAL_ERROR' }, 500);
      }
    };

    const response = await respond();
    await logRequest({
      keyId: key.keyId, path: pathname, query: search.slice(1), status: response.status, ipAddress: getClientIp(request),
    });
    return response;
  };
}
