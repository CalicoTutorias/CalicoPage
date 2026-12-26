/**
 * GET /api/cron/sync-calendars — daily Vercel Cron (vercel.json). Re-reads the
 * Google calendars of every connected tutor, so their published hours follow
 * the events they added since the last sync. See calendar-auto-sync.service.
 *
 * Auth: requireCronSecret (`Authorization: Bearer <CRON_SECRET>`, sent by Vercel).
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextResponse } from 'next/server';
import { requireCronSecret } from '@/lib/auth/guards';
import { syncAllTutors } from '@/lib/services/calendar-auto-sync.service';

export async function GET(request) {
  const auth = requireCronSecret(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const result = await syncAllTutors();
    console.log('[cron/sync-calendars]', JSON.stringify(result));
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error('[cron/sync-calendars]', err.message);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
