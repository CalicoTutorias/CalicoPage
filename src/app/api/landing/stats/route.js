/**
 * GET /api/landing/stats — Figures of the public landing (no login).
 * { success, stats: { students, tutors, courses, rating, reviews } }
 */

import { NextResponse } from 'next/server';
import { publicCacheHeaders } from '@/lib/http/cache-headers';
import { getLandingStats } from '@/lib/services/landing-stats.service';

export const dynamic = 'force-dynamic';

// They move a little each day: an hour late is fine.
const STATS_CACHE_SECONDS = 3600;

export async function GET() {
  try {
    const stats = await getLandingStats();
    return NextResponse.json({ success: true, stats }, { headers: publicCacheHeaders(STATS_CACHE_SECONDS) });
  } catch (error) {
    console.error('[GET /api/landing/stats] Error:', error.message);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
