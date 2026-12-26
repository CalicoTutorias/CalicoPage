/**
 * Google Calendar syncs the tutor does not ask for: the daily one
 * (GET /api/cron/sync-calendars) and the one right before a booking is charged.
 * Both run the same sync as the "Sincronizar" button.
 */

import * as availabilityRepo from '../repositories/availability.repository';
import { syncAvailabilityFromCalendar } from './availability.service';
import { syncCalendarIdsOf } from '@/shared/availability/bookable-blocks';

/** Tutors synced at the same time by the daily job. */
const CONCURRENCY = 4;

/** The job stops starting tutors here, before the route's 60 s limit. */
const TIME_BUDGET_MS = 45_000;

/** A sync this recent is good enough to book on. */
const FRESH_MS = 2 * 60_000;

/** What a student waits for Google before paying, at most. */
const BOOKING_TIMEOUT_MS = 6_000;

/**
 * Sync every tutor with a live Google connection. One tutor failing never
 * stops the rest: their sync error is recorded in `schedules` (admin panel).
 *
 * @returns {Promise<{ found: number, synced: number, failed: number, pending: number }>}
 *   pending — not reached within the time budget; they go first tomorrow
 */
export async function syncAllTutors({ budgetMs = TIME_BUDGET_MS } = {}) {
  const queue = await availabilityRepo.findTutorIdsToSync();
  const found = queue.length;
  const deadline = Date.now() + budgetMs;
  let synced = 0;
  let failed = 0;

  const worker = async () => {
    while (queue.length > 0 && Date.now() < deadline) {
      const tutorId = queue.shift();
      try {
        await syncAvailabilityFromCalendar(tutorId);
        synced += 1;
      } catch (err) {
        failed += 1;
        console.warn('[calendar-auto-sync] Tutor not synced', { tutorId, code: err?.code ?? 'UNKNOWN' });
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  return { found, synced, failed, pending: queue.length };
}

/**
 * Bring the tutor's availability up to date before a booking is checked.
 * Never throws and never holds the student long: if Google fails or is slow,
 * the booking goes on with the last availability we have.
 *
 * @param {string} tutorId
 */
export async function refreshBeforeBooking(tutorId) {
  let timer;
  try {
    const schedule = await availabilityRepo.findScheduleByUserId(tutorId);
    if (!schedule?.calendarConnectedAt || syncCalendarIdsOf(schedule).length === 0) return;

    const age = Date.now() - new Date(schedule.calendarLastSyncedAt ?? 0).getTime();
    if (schedule.calendarLastSyncOk && age < FRESH_MS) return;

    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), BOOKING_TIMEOUT_MS);
    });
    await Promise.race([syncAvailabilityFromCalendar(tutorId), timeout]);
  } catch (err) {
    console.warn('[calendar-auto-sync] Booking checked with the last known availability', {
      tutorId, reason: err?.code ?? err?.message,
    });
  } finally {
    clearTimeout(timer);
  }
}
