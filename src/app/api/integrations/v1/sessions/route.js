/**
 * GET /api/integrations/v1/sessions?status=&from=&to=&upcoming=&limit=&offset=
 * Tutoring sessions, latest first (soonest first with upcoming=true). `from`
 * and `to` are Bogotá days, both inclusive. Test courses are left out.
 *
 * Auth: integration key with `sessions:read`.
 */

export const dynamic = 'force-dynamic';

import { integrationRoute } from '@/lib/http/integration-route';
import * as dataService from '@/lib/services/integration-data.service';
import { sessionsQuery } from '../_schemas';

export const GET = integrationRoute({ scope: 'sessions:read', schema: sessionsQuery }, ({ query }) => {
  const { status, ...filters } = query;
  return dataService.listSessions({ ...filters, statuses: status ? [status] : [] });
});
