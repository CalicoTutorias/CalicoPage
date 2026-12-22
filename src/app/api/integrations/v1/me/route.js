/**
 * GET /api/integrations/v1/me — name and scopes of the key, to check a setup.
 *
 * Auth: integration key (any scope).
 */

export const dynamic = 'force-dynamic';

import { integrationRoute } from '@/lib/http/integration-route';
import { emptyQuery } from '../_schemas';

export const GET = integrationRoute({ schema: emptyQuery }, async ({ key }) => ({ name: key.name, scopes: key.scopes }));
