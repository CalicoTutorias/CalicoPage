/**
 * GET /api/landing/example — One real hour that can be booked, for the public
 * landing (no login, read-only).
 * { success, example: { course: { id, name, code, career }, tutor: { firstName, photoUrl,
 *   rating, reviewCount }, startTimestamp, durationMinutes, price } | null }
 */

import { NextResponse } from 'next/server';
import { publicCacheHeaders } from '@/lib/http/cache-headers';
import { getLandingExample } from '@/lib/services/landing-example.service';

export const dynamic = 'force-dynamic';

// The landing gets many visits. The hour may be taken meanwhile: the booking
// page checks it again. Both together stay well under the 6 h booking notice.
const EXAMPLE_CACHE_SECONDS = 15 * 60;

export async function GET() {
  try {
    const example = await getLandingExample();
    return NextResponse.json(
      { success: true, example },
      { headers: publicCacheHeaders(EXAMPLE_CACHE_SECONDS, EXAMPLE_CACHE_SECONDS) },
    );
  } catch (error) {
    console.error('[GET /api/landing/example] Error:', error.message);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
