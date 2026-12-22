/**
 * GET /api/integrations/v1/courses?search=&limit=&offset=
 * Course catalogue; `search` matches code, name and aliases.
 *
 * Auth: integration key with `courses:read`.
 */

export const dynamic = 'force-dynamic';

import { integrationRoute } from '@/lib/http/integration-route';
import * as dataService from '@/lib/services/integration-data.service';
import { coursesQuery } from '../_schemas';

export const GET = integrationRoute({ scope: 'courses:read', schema: coursesQuery }, ({ query }) =>
  dataService.listCourses(query));
