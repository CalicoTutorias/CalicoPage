/**
 * GET /api/integrations/v1/applications?status=&from=&to=&limit=&offset=
 * Tutor applications, latest first: who applied, with email and phone, for
 * which courses and what they answered. `from` and `to` are Bogotá days of
 * submission, both inclusive. No payout key, grades file or video links.
 *
 * Auth: integration key with `applications:read`.
 */

export const dynamic = 'force-dynamic';

import { integrationRoute } from '@/lib/http/integration-route';
import * as dataService from '@/lib/services/integration-data.service';
import { applicationsQuery } from '../_schemas';

export const GET = integrationRoute({ scope: 'applications:read', schema: applicationsQuery }, ({ query }) =>
  dataService.listApplications(query));
