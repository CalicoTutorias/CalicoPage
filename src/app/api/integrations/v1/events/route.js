/**
 * GET /api/integrations/v1/events?filter=all|draft|published|finished|canceled
 * Events ("repasos") with their registration counts, latest first.
 *
 * Auth: integration key with `events:read`.
 */

export const dynamic = 'force-dynamic';

import { integrationRoute } from '@/lib/http/integration-route';
import * as dataService from '@/lib/services/integration-data.service';
import { eventsQuery } from '../_schemas';

export const GET = integrationRoute({ scope: 'events:read', schema: eventsQuery }, ({ query }) =>
  dataService.listEvents(query));
