/**
 * GET /api/admin/metrics/period?from=YYYY-MM-DD&to=YYYY-MM-DD&bucket=week|month
 * Everything period-bound on the admin metrics page: buckets for the
 * activity/earnings chart, KPIs with the previous period of the same size,
 * where the net came from and the course/tutor rankings. `from`/`to` are
 * Bogotá calendar days, `to` exclusive (src/shared/metrics/period.js).
 *
 * Auth: admin user. Cached 5 min in the service.
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import * as metricsService from '@/lib/services/admin-metrics.service';
import { parsePeriod } from '@/shared/metrics/period';

export async function GET(request) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(request.url);
  const period = parsePeriod({
    from: searchParams.get('from'),
    to: searchParams.get('to'),
    bucket: searchParams.get('bucket'),
  });
  if (!period.ok) {
    return NextResponse.json({ success: false, error: period.error }, { status: 400 });
  }

  try {
    const data = await metricsService.getPeriodMetrics(period);
    return NextResponse.json({ success: true, ...data });
  } catch (err) {
    console.error('[GET /api/admin/metrics/period]', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
