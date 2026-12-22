/**
 * GET /api/integrations/v1/metrics?from=YYYY-MM-DD&to=YYYY-MM-DD&bucket=week|month
 * Activity of a period (Bogotá days, `to` exclusive) next to the previous one.
 * Counts and hours only, no money.
 *
 * Auth: integration key with `metrics:read`.
 */

export const dynamic = 'force-dynamic';

import { integrationRoute } from '@/lib/http/integration-route';
import * as dataService from '@/lib/services/integration-data.service';
import { metricsQuery } from '../_schemas';

export const GET = integrationRoute({ scope: 'metrics:read', schema: metricsQuery }, ({ query }) =>
  dataService.getMetrics(query));
