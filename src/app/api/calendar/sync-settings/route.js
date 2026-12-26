/**
 * PUT /api/calendar/sync-settings
 *
 * Saves the tutor's calendar window in one step: which Google calendars are
 * read, what their events mean and, the first time in "busy" mode, the hours
 * they could teach.
 *   "busy"      — events = taken; Calico publishes the tutor's hours minus them
 *   "available" — events = the times students can book
 *
 * Auth: approved tutor
 * Body: { calendarIds: string[], mode: "busy" | "available",
 *         workingHours?: { days: number[], startTime: "HH:MM", endTime: "HH:MM" } }
 * Response 200: { success }
 * Response 400: invalid body (code WORKING_HOURS_REQUIRED | INVALID_WORKING_HOURS
 *               when the hours are the problem)
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireTutor } from '@/lib/auth/guards';
import * as availabilityService from '@/lib/services/availability.service';

const MAX_CALENDARS = 10;

const settingsSchema = z.object({
  calendarIds: z.array(z.string().trim().min(1).max(300)).min(1).max(MAX_CALENDARS),
  mode: z.enum(['available', 'busy']),
  workingHours: z.object({
    days: z.array(z.number().int().min(0).max(6)),
    startTime: z.string(),
    endTime: z.string(),
  }).nullish(),
});

export async function PUT(request) {
  const auth = await requireTutor(request);
  if (auth instanceof NextResponse) return auth;

  const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  try {
    await availabilityService.saveCalendarSettings(auth.sub, parsed.data);
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err.code === 'WORKING_HOURS_REQUIRED' || err.code === 'INVALID_WORKING_HOURS') {
      return NextResponse.json({ success: false, error: err.message, code: err.code }, { status: 400 });
    }
    throw err;
  }
}
