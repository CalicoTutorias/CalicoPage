/**
 * GET /api/cron/complete-sessions — daily Vercel Cron (vercel.json). Completes
 * the Accepted sessions that ended over an hour ago, so students are asked to
 * rate them and tutors to rate their students. See session-auto-complete.service.
 * Also drops the integration request logs past their retention, and warns about
 * and closes the prepaid packages that expire (package-lifecycle.service), and
 * tells the admins about repasos without enough students (event-minimum.service),
 * and deletes the session chats past their 30 days (session-chat.service).
 *
 * Auth: requireCronSecret (`Authorization: Bearer <CRON_SECRET>`, sent by Vercel).
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireCronSecret } from '@/lib/auth/guards';
import * as autoCompleteService from '@/lib/services/session-auto-complete.service';
import { notifyEventsBelowMinimum } from '@/lib/services/event-minimum.service';
import { runPackageExpiry } from '@/lib/services/package-lifecycle.service';
import { pruneRequestLogs } from '@/lib/services/integration-key.service';
import { pruneChats } from '@/lib/services/session-chat.service';
import { invalidateAllMetrics } from '@/lib/services/admin-metrics.service';

export async function GET(request) {
  const auth = requireCronSecret(request);
  if (auth instanceof NextResponse) return auth;

  await pruneRequestLogs(); // never throws
  const repasos = await notifyEventsBelowMinimum(); // never throws
  const chats = await pruneChats(); // never throws

  try {
    const completed = await autoCompleteService.autoCompleteEndedSessions();
    // After it: a package is only closed once its last session is completed.
    const result = { ...completed, packages: await runPackageExpiry(), repasos, chats };
    if (completed.completed > 0 || result.packages.closed > 0) invalidateAllMetrics();
    console.log('[cron/complete-sessions]', JSON.stringify(result));
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error('[cron/complete-sessions]', err.message);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
