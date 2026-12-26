/**
 * GET  /api/availabilities?userId={id} — Public: list availability blocks for a tutor
 * POST /api/availabilities              — Tutor: create a block, or the same weekly block on several days
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireTutor } from '@/lib/auth/guards';
import * as availabilityService from '@/lib/services/availability.service';

const createSchema = z
  .object({
    recurring:    z.boolean().default(true),
    dayOfWeek:    z.number().int().min(0).max(6).optional(),
    daysOfWeek:   z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    specificDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format YYYY-MM-DD').optional(),
    startTime:    z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM'),
    endTime:      z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM'),
    label:        z.string().max(160).optional(),
  })
  .refine(
    (d) => (d.recurring ? (d.daysOfWeek ?? d.dayOfWeek) !== undefined : d.specificDate !== undefined),
    {
      message:
        'dayOfWeek o daysOfWeek es requerido para bloques recurrentes; specificDate es requerido para bloques no recurrentes',
    },
  );

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const userId = searchParams.get('userId')?.trim();

  if (!userId) {
    return NextResponse.json(
      { success: false, error: 'userId query param is required' },
      { status: 400 },
    );
  }

  // Get availability blocks, booked sessions, and buffer time
  const { availabilities, bookedSessions, bufferMinutes, maxSessionMinutes } = await availabilityService.getFreeAvailabilityByUserId(userId);

  return NextResponse.json({
    success: true,
    availabilities,
    bookedSessions,
    bufferMinutes,
    maxSessionMinutes,
  });
}

/**
 * Convert "HH:MM" string to a Date with only time component (1970-01-01).
 * This matches Prisma's @db.Time() storage.
 */
function timeStringToDate(timeStr) {
  return new Date(`1970-01-01T${timeStr}:00.000Z`);
}

export async function POST(request) {
  const auth = await requireTutor(request);
  if (auth instanceof NextResponse) return auth;

  const body = await request.json();
  const parsed = createSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  const { recurring, daysOfWeek, dayOfWeek, specificDate, label } = parsed.data;
  const block = {
    userId:    auth.sub,
    startTime: timeStringToDate(parsed.data.startTime),
    endTime:   timeStringToDate(parsed.data.endTime),
    label,
  };

  try {
    if (recurring && daysOfWeek) {
      const { createdDays, skippedDays } = await availabilityService.createWeeklyAvailability({ ...block, daysOfWeek });
      return NextResponse.json({ success: true, createdDays, skippedDays }, { status: 201 });
    }

    const created = await availabilityService.createAvailability({
      ...block, recurring, dayOfWeek, specificDate: specificDate ?? null,
    });

    return NextResponse.json({ success: true, availability: created }, { status: 201 });
  } catch (err) {
    if (err.code === 'OVERLAP') {
      return NextResponse.json(
        { success: false, error: err.message, code: 'OVERLAP' },
        { status: 409 },
      );
    }
    if (err.code === 'INVALID_TIMES') {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: 400 },
      );
    }
    throw err;
  }
}
