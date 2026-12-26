/**
 * POST /api/calendar/disconnect
 * Disconnect Google Calendar: revoke the stored credential and pause the sync
 * (the mirrored `calendar_sync` blocks go, what the tutor chose stays).
 */

import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/middleware';
import * as availabilityService from '@/lib/services/availability.service';
import * as calendarCredentialService from '@/lib/services/calendar-credential.service';
import { clearLegacyCalendarCookies } from '@/lib/http/legacy-calendar-cookies';

export async function POST(request) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;

  try {
    await calendarCredentialService.revoke(auth.sub);

    const removedSyncedBlocks = await availabilityService.pauseCalendarSync(auth.sub);

    const response = NextResponse.json({
      success: true,
      message: 'Disconnected from Google Calendar',
      removedSyncedBlocks,
    });
    clearLegacyCalendarCookies(response);
    return response;
  } catch (error) {
    console.error('[calendar/disconnect] failed', { code: error?.code || 'CALENDAR_DISCONNECT_FAILED' });
    return NextResponse.json(
      { success: false, error: 'Error disconnecting from calendar' },
      { status: 500 },
    );
  }
}
