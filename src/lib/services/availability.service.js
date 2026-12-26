/**
 * Availability Service
 * Business logic for tutor weekly availability and schedule configuration.
 */

import * as availabilityRepo from '../repositories/availability.repository';
import * as calendarService from './calendar.service';
import * as calendarCredentialService from './calendar-credential.service';
import * as courseNotifyService from './course-notify.service';
import prisma from '../prisma';
import { DEFAULT_TIMEZONE } from '@/shared/config/availability';
import {
  AVAILABILITY_SOURCE_CALENDAR_SYNC,
  AVAILABILITY_SOURCE_MANUAL,
  CALENDAR_SYNC_MODE_AVAILABLE,
  CALENDAR_SYNC_MODE_BUSY,
  CALENDAR_SYNC_MODE_BUSY_PAUSED,
  blockAppliesToDate,
  chosenSyncMode,
  getBlockSource,
  selectBookableBlocks,
  syncCalendarIdsOf,
} from '@/shared/availability/bookable-blocks';
import { workingHoursError } from '@/shared/availability/working-hours';
import { maxSessionMinutesOf } from '@/shared/sessions/session-duration';

// ===== SERIALIZE @db.Time() FOR JSON =====
// Prisma maps PostgreSQL TIME → JS Date on 1970-01-01 UTC. API clients expect wall-clock strings.

function formatTimeForApi(value) {
  if (value == null) return null;
  if (typeof value === 'string') {
    const m = value.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) {
      const h = m[1].padStart(2, '0');
      const min = m[2];
      const s = (m[3] ?? '00').padStart(2, '0');
      return `${h}:${min}:${s}`;
    }
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(11, 19);
}

function serializeDateForApi(value) {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  // Return YYYY-MM-DD using UTC parts (DB stores it as DATE at midnight UTC)
  return d.toISOString().substring(0, 10);
}

function serializeAvailabilityRow(row) {
  if (!row) return row;
  return {
    ...row,
    startTime:    formatTimeForApi(row.startTime),
    endTime:      formatTimeForApi(row.endTime),
    specificDate: serializeDateForApi(row.specificDate),
  };
}

function serializeAvailabilityRows(rows) {
  if (!Array.isArray(rows)) return rows;
  return rows.map(serializeAvailabilityRow);
}

async function triggerNotifyMeEvaluation(userId, reason) {
  try {
    await courseNotifyService.evaluateTutorAvailabilityNotifications(userId);
  } catch (err) {
    console.error(`[availability] Notify Me evaluation failed after ${reason}:`, err.message);
  }
}

// ===== SLOT BUSINESS RULES =====
// Slots are always exactly 1h long and must start at one of these minute marks.
// Both start and end of an Availability block must fall on these marks too,
// so the block cleanly subdivides into 1h slots.
const ALLOWED_SLOT_MINUTES = new Set([0, 10, 20, 30, 40, 45, 50]);
const SLOT_DURATION_MS = 60 * 60 * 1000;

function getMinuteFromTime(value) {
  if (value instanceof Date) return value.getUTCMinutes();
  const m = String(value).match(/^\d{1,2}:(\d{2})/);
  return m ? parseInt(m[1], 10) : NaN;
}

function getMsSinceMidnight(value) {
  if (value instanceof Date) {
    return (
      value.getUTCHours() * 3600_000 +
      value.getUTCMinutes() * 60_000 +
      value.getUTCSeconds() * 1000
    );
  }
  const m = String(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return NaN;
  return (
    (parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) * 60_000 +
    parseInt(m[3] || '0', 10) * 1000
  );
}

function validateBlockTimes(startTime, endTime) {
  const startMinute = getMinuteFromTime(startTime);
  const endMinute = getMinuteFromTime(endTime);
  if (!ALLOWED_SLOT_MINUTES.has(startMinute) || !ALLOWED_SLOT_MINUTES.has(endMinute)) {
    const err = new Error(
      'Las horas deben empezar y terminar en :00, :10, :20, :30, :40, :45 o :50',
    );
    err.code = 'INVALID_TIMES';
    throw err;
  }
  const startMs = getMsSinceMidnight(startTime);
  const endMs = getMsSinceMidnight(endTime);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    const err = new Error('Hora inválida');
    err.code = 'INVALID_TIMES';
    throw err;
  }
  if (endMs - startMs < SLOT_DURATION_MS) {
    const err = new Error('El bloque debe durar al menos 1 hora');
    err.code = 'INVALID_TIMES';
    throw err;
  }
}

/** The name a tutor gives a block: trimmed, 160 characters at most, empty = none. */
function normalizeLabel(label) {
  return String(label ?? '').trim().slice(0, 160) || null;
}

// ===== AVAILABILITY BLOCKS =====

export async function getAvailabilityByUserId(userId) {
  const rows = await availabilityRepo.findAvailabilityByUserId(userId);
  return serializeAvailabilityRows(rows);
}

export async function getAvailabilityByDay(userId, dayOfWeek) {
  const rows = await availabilityRepo.findAvailabilityByDay(userId, dayOfWeek);
  return serializeAvailabilityRows(rows);
}

/**
 * Create a single availability block with overlap validation.
 *
 * - If recurring=true (default): dayOfWeek is required, specificDate must be absent.
 * - If recurring=false: specificDate (YYYY-MM-DD) is required; dayOfWeek is derived from it.
 *
 * @throws Error with code OVERLAP | INVALID_TIMES
 */
export async function createAvailability({ userId, dayOfWeek, startTime, endTime, recurring = true, specificDate = null, label = null }) {
  let resolvedDayOfWeek = dayOfWeek;
  let resolvedSpecificDate = null;

  if (!recurring) {
    if (!specificDate) {
      const err = new Error('specificDate es requerido cuando el bloque no es recurrente');
      err.code = 'INVALID_TIMES';
      throw err;
    }
    resolvedSpecificDate = new Date(specificDate);
    if (Number.isNaN(resolvedSpecificDate.getTime())) {
      const err = new Error('specificDate inválido (usa YYYY-MM-DD)');
      err.code = 'INVALID_TIMES';
      throw err;
    }
    // Derive dayOfWeek from date (local date parts to avoid UTC shift)
    const [y, m, d] = specificDate.split('-').map(Number);
    resolvedDayOfWeek = new Date(y, m - 1, d).getDay();
  }

  if (startTime >= endTime) {
    const err = new Error('startTime must be before endTime');
    err.code = 'INVALID_TIMES';
    throw err;
  }

  validateBlockTimes(startTime, endTime);

  const overlap = await availabilityRepo.findOverlap(
    userId, resolvedDayOfWeek, startTime, endTime, null,
    { recurring, specificDate: resolvedSpecificDate, source: AVAILABILITY_SOURCE_MANUAL },
  );
  if (overlap) {
    const err = new Error('El horario se cruza con un bloque existente');
    err.code = 'OVERLAP';
    err.conflictingBlock = overlap;
    throw err;
  }

  const created = await availabilityRepo.createAvailability({
    userId,
    dayOfWeek: resolvedDayOfWeek,
    startTime,
    endTime,
    recurring,
    specificDate: resolvedSpecificDate,
    label: normalizeLabel(label),
  });
  await triggerNotifyMeEvaluation(userId, 'createAvailability');
  return serializeAvailabilityRow(created);
}

/**
 * The same weekly block on several days. A day that already has a manual block
 * crossing those hours is left as it was, and the rest are created.
 *
 * @param {{ userId: string, daysOfWeek: number[], startTime: Date, endTime: Date, label?: string|null }} block
 * @returns {Promise<{ createdDays: number[], skippedDays: number[] }>}
 * @throws Error with code INVALID_TIMES, or OVERLAP when no day is free
 */
export async function createWeeklyAvailability({ userId, daysOfWeek, startTime, endTime, label = null }) {
  validateBlockTimes(startTime, endTime);

  const days = [...new Set(daysOfWeek)];
  const overlaps = await Promise.all(days.map((day) => availabilityRepo.findOverlap(
    userId, day, startTime, endTime, null,
    { recurring: true, specificDate: null, source: AVAILABILITY_SOURCE_MANUAL },
  )));
  const createdDays = days.filter((_, i) => !overlaps[i]);
  const skippedDays = days.filter((_, i) => overlaps[i]);

  if (createdDays.length === 0) {
    const err = new Error('El horario se cruza con un bloque existente');
    err.code = 'OVERLAP';
    throw err;
  }

  await availabilityRepo.createWeeklyBlocks(userId, {
    days: createdDays, startTime, endTime, label: normalizeLabel(label),
  });
  await triggerNotifyMeEvaluation(userId, 'createWeeklyAvailability');
  return { createdDays, skippedDays };
}

/**
 * Update an existing availability block with overlap validation.
 *
 * Supports changing recurring flag and/or specificDate.
 * When switching to non-recurring, specificDate is required.
 * When switching to recurring, specificDate is cleared.
 *
 * @throws Error with code OVERLAP | INVALID_TIMES | NOT_FOUND | FORBIDDEN
 */
export async function updateAvailability(id, userId, data) {
  const existing = await availabilityRepo.findAvailabilityById(id);
  if (!existing) {
    const err = new Error('Availability block not found');
    err.code = 'NOT_FOUND';
    throw err;
  }

  if (existing.userId !== userId) {
    const err = new Error('Not authorized to modify this block');
    err.code = 'FORBIDDEN';
    throw err;
  }

  // Resolve the final recurring flag and specificDate.
  // Existing rows pre-migration may have recurring=undefined → default to true.
  const recurring = data.recurring !== undefined ? data.recurring : (existing.recurring ?? true);

  let resolvedSpecificDate = existing.specificDate;
  let resolvedDayOfWeek = data.dayOfWeek ?? existing.dayOfWeek;

  if (data.specificDate !== undefined) {
    resolvedSpecificDate = data.specificDate ? new Date(data.specificDate) : null;
  }

  if (!recurring) {
    if (!resolvedSpecificDate) {
      const err = new Error('specificDate es requerido cuando el bloque no es recurrente');
      err.code = 'INVALID_TIMES';
      throw err;
    }
    // Always re-derive dayOfWeek from specificDate for one-time blocks
    const dateStr = resolvedSpecificDate instanceof Date
      ? resolvedSpecificDate.toISOString().substring(0, 10)
      : String(resolvedSpecificDate).substring(0, 10);
    const [y, m, d] = dateStr.split('-').map(Number);
    resolvedDayOfWeek = new Date(y, m - 1, d).getDay();
  } else {
    resolvedSpecificDate = null; // switching to recurring clears the date
  }

  const startTime = data.startTime ?? existing.startTime;
  const endTime = data.endTime ?? existing.endTime;

  if (startTime >= endTime) {
    const err = new Error('startTime must be before endTime');
    err.code = 'INVALID_TIMES';
    throw err;
  }

  validateBlockTimes(startTime, endTime);

  const overlap = await availabilityRepo.findOverlap(
    userId, resolvedDayOfWeek, startTime, endTime, id,
    { recurring, specificDate: resolvedSpecificDate, source: getBlockSource(existing) },
  );
  if (overlap) {
    const err = new Error('El horario se cruza con un bloque existente');
    err.code = 'OVERLAP';
    err.conflictingBlock = overlap;
    throw err;
  }

  const patch = {
    dayOfWeek:    resolvedDayOfWeek,
    recurring,
    specificDate: resolvedSpecificDate,
  };
  if (data.startTime !== undefined) patch.startTime = data.startTime;
  if (data.endTime !== undefined) patch.endTime = data.endTime;
  if (data.label !== undefined) patch.label = normalizeLabel(data.label);

  const updated = await availabilityRepo.updateAvailability(id, patch);
  await triggerNotifyMeEvaluation(userId, 'updateAvailability');
  return serializeAvailabilityRow(updated);
}

/**
 * Delete an availability block (with ownership check).
 */
export async function deleteAvailability(id, userId) {
  const existing = await availabilityRepo.findAvailabilityById(id);
  if (!existing) {
    const err = new Error('Availability block not found');
    err.code = 'NOT_FOUND';
    throw err;
  }

  if (existing.userId !== userId) {
    const err = new Error('Not authorized to delete this block');
    err.code = 'FORBIDDEN';
    throw err;
  }

  await availabilityRepo.deleteAvailability(id);
}

/**
 * What stays after disconnecting Google Calendar: the manual blocks, published.
 * The `calendar_sync` ones go: nobody would refresh them. The calendars and the
 * mode the tutor chose are kept for when they connect again.
 *
 * @returns {Promise<number>} number of synced blocks removed
 */
export async function pauseCalendarSync(userId) {
  const schedule = await availabilityRepo.findScheduleByUserId(userId);
  await availabilityRepo.upsertSchedule(userId, {
    calendarConnectedAt: null,
    calendarLastSyncedAt: null,
    calendarLastSyncOk: null,
    calendarSyncMode: chosenSyncMode(schedule) === CALENDAR_SYNC_MODE_BUSY
      ? CALENDAR_SYNC_MODE_BUSY_PAUSED
      : CALENDAR_SYNC_MODE_AVAILABLE,
  });
  return availabilityRepo.deleteCalendarSyncedAvailability(userId);
}

/**
 * Replace all blocks for a given day — validates each block for overlap with siblings.
 */
export async function replaceAvailabilityForDay(userId, dayOfWeek, blocks) {
  // Validate all blocks
  for (const block of blocks) {
    if (block.startTime >= block.endTime) {
      const err = new Error('startTime must be before endTime in all blocks');
      err.code = 'INVALID_TIMES';
      throw err;
    }
    validateBlockTimes(block.startTime, block.endTime);
  }

  // Check for overlap between the new blocks themselves
  const sorted = [...blocks].sort((a, b) => (a.startTime < b.startTime ? -1 : 1));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startTime < sorted[i - 1].endTime) {
      const err = new Error('Los bloques proporcionados se solapan entre sí');
      err.code = 'OVERLAP';
      throw err;
    }
  }

  const created = await availabilityRepo.replaceAvailabilityForDay(userId, dayOfWeek, blocks);
  if (created.length > 0) {
    await triggerNotifyMeEvaluation(userId, 'replaceAvailabilityForDay');
  }
  return serializeAvailabilityRows(created);
}

// ===== CALENDAR SYNC =====

/**
 * Sync availability from the tutor's Google Calendar.
 *
 * Calendar resolution (fallback chain):
 *  1. Every calendar the tutor selected (`syncCalendarIdsOf`)
 *  2. Search for a calendar named "Disponibilidad" (case-insensitive)
 *  3. Fall back to the primary Google Calendar
 *
 * If any of them cannot be read, nothing changes (CALENDAR_READ_FAILED).
 *
 * Mode (schedules.calendarSyncMode):
 *  - "available" (default): events = slots the tutor IS free → imported as availability blocks
 *  - "busy": events = busy time. The tutor's manual blocks are the BASE (working
 *    hours); the sync subtracts the events from that base and materializes the
 *    remaining free time as one-time `calendar_sync` blocks for the next
 *    SYNC_WINDOW_DAYS days. In this mode the base itself is not published
 *    (see `selectBookableBlocks`), otherwise the subtraction would be moot.
 *
 * The Google access token comes from `calendar-credential.service` (persisted,
 * encrypted, refreshed on demand); a missing or revoked connection surfaces as
 * `CalendarAuthError`.
 *
 * @param {string} userId
 * @returns {Promise<{ synced, removed, skipped, total, calendarNames, mode, baseBlocks, warning }>}
 *   baseBlocks — number of manual blocks used as base (busy mode only, else null)
 *   warning    — 'NO_BASE_BLOCKS' when busy mode has nothing to subtract from
 */
export async function syncAvailabilityFromCalendar(userId) {
  try {
    const result = await _syncAvailabilityFromCalendar(userId);
    await _recordSyncOutcome(userId, true);
    return result;
  } catch (err) {
    // Deja constancia del fallo para que el panel admin pueda distinguir
    // "sincronizó y no tiene horas" de "hace días que la sincronización falla".
    await _recordSyncOutcome(userId, false);
    throw err;
  }
}

/**
 * Marca el resultado de la última sincronización en `schedules`.
 * Best-effort: si esto falla no debe tumbar la sincronización en sí.
 */
async function _recordSyncOutcome(userId, ok) {
  try {
    const schedule = await availabilityRepo.findScheduleByUserId(userId);

    await availabilityRepo.upsertSchedule(userId, {
      calendarLastSyncedAt: new Date(),
      calendarLastSyncOk: ok,
      // Una sincronización correcta implica conexión viva. Solo se escribe si
      // aún no había fecha, para no perder cuándo se conectó por primera vez
      // (cubre a los tutores conectados antes de que existiera la columna).
      ...(ok && !schedule?.calendarConnectedAt ? { calendarConnectedAt: new Date() } : {}),
    });
  } catch (err) {
    console.error('[syncAvailabilityFromCalendar] no se pudo registrar el estado de sync:', err);
  }
}

/**
 * The calendars the tutor chose or, without a choice, the one named
 * "Disponibilidad" and then the primary one.
 */
function _resolveTargetCalendars(calendars, chosenIds) {
  if (chosenIds.length > 0) {
    // One missing from the list may only be hidden in Google: it is still read.
    return chosenIds.map((id) => calendars.find((c) => c.id === id) ?? { id });
  }

  const fallback = calendars.find((c) => c.summary?.trim().toLowerCase() === 'disponibilidad')
    ?? calendars.find((c) => c.primary === true)
    ?? calendars[0];
  if (!fallback) {
    const err = new Error('No se encontró ningún calendario en tu cuenta de Google.');
    err.code = 'CALENDAR_NOT_FOUND';
    throw err;
  }
  return [fallback];
}

async function _syncAvailabilityFromCalendar(userId) {
  // 1. Access token vigente (renovado y persistido si hacía falta)
  const { accessToken: validToken } = await calendarCredentialService.getAccessToken(userId);

  // 2. Resolve which calendars to read
  const schedule = await availabilityRepo.findScheduleByUserId(userId);
  const mode = chosenSyncMode(schedule);
  const targets = _resolveTargetCalendars(
    await calendarService.listCalendars(validToken),
    syncCalendarIdsOf(schedule),
  );

  // 3. Fetch events for the sync window. Google expresses them in the tutor's
  //    timezone so the wall-clock hours line up with the availability blocks
  //    (which are stored as local TIME + dayOfWeek in that same zone).
  const timeZone = schedule?.timezone || DEFAULT_TIMEZONE;
  const now = new Date();
  const timeMin = now.toISOString();
  const timeMax = new Date(now.getTime() + SYNC_WINDOW_DAYS * MS_PER_DAY).toISOString();

  // All or nothing: skipping a calendar that fails would publish as free the
  // hours it says are taken. The previous availability stays as it was.
  const eventsByCalendar = await Promise.all(targets.map(async (calendar) => {
    try {
      return await calendarService.listEvents(validToken, calendar.id, timeMin, timeMax, { timeZone });
    } catch (cause) {
      const err = new Error('No se pudo leer uno de tus calendarios de Google.', { cause });
      err.code = 'CALENDAR_READ_FAILED';
      throw err;
    }
  }));

  const activeEvents = eventsByCalendar.flat().filter((e) => e.status !== 'cancelled');

  const allBlocks = await availabilityRepo.findAvailabilityByUserId(userId);
  const currentSyncedBlocks = allBlocks.filter(
    (b) => getBlockSource(b) === AVAILABILITY_SOURCE_CALENDAR_SYNC,
  );

  let newBlocks;
  let baseBlocks = null;
  const calendarNames = targets.map((c) => c.summary ?? c.id);

  if (mode === CALENDAR_SYNC_MODE_BUSY) {
    const manualBlocks = allBlocks.filter(
      (b) => getBlockSource(b) === AVAILABILITY_SOURCE_MANUAL,
    );
    baseBlocks = manualBlocks.length;
    newBlocks = deriveFreeBlocksFromBusyEvents({
      baseBlocks: manualBlocks,
      events: activeEvents,
      timeZone,
      now,
    });
  } else {
    newBlocks = _buildBlocksFromAvailableEvents(
      activeEvents.filter((e) => e.start?.dateTime && e.end?.dateTime),
    );
  }

  // 4. Diff against current calendar_sync blocks in the DB

  function blockKey(b) {
    const s = b.startTime instanceof Date ? b.startTime.toISOString().substring(11, 16) : String(b.startTime).substring(0, 5);
    const e = b.endTime   instanceof Date ? b.endTime.toISOString().substring(11, 16)   : String(b.endTime).substring(0, 5);
    if (b.recurring === false && b.specificDate) {
      const date = b.specificDate instanceof Date
        ? b.specificDate.toISOString().substring(0, 10)
        : String(b.specificDate).substring(0, 10);
      return `once:${date}-${s}-${e}`;
    }
    return `weekly:${b.dayOfWeek}-${s}-${e}`;
  }

  const currentKeys = new Set(currentSyncedBlocks.map(blockKey));
  const newKeys     = new Set(newBlocks.map(blockKey));

  const added   = newBlocks.filter((b) => !currentKeys.has(blockKey(b)));
  const removed = currentSyncedBlocks.filter((b) => !newKeys.has(blockKey(b)));
  const skipped = newBlocks.length - added.length;

  // 5. Replace only calendar_sync blocks; manual blocks are untouched
  await availabilityRepo.replaceCalendarSyncedAvailability(userId, newBlocks);
  // Back from a disconnection. After the blocks: in «busy» only they are
  // published, so the tutor is never left with nothing in between.
  if (schedule?.calendarSyncMode === CALENDAR_SYNC_MODE_BUSY_PAUSED) {
    await availabilityRepo.upsertSchedule(userId, { calendarSyncMode: mode });
  }
  if (newBlocks.length > 0) {
    await triggerNotifyMeEvaluation(userId, 'syncAvailabilityFromCalendar');
  }

  return {
    synced:       added.length,
    removed:      removed.length,
    skipped,
    total:        newBlocks.length,
    calendarNames,
    mode,
    baseBlocks,
    warning: mode === CALENDAR_SYNC_MODE_BUSY && baseBlocks === 0 ? 'NO_BASE_BLOCKS' : null,
  };
}

/**
 * "Available" mode: convert Google Calendar events → availability blocks.
 * Recurring event instances are deduplicated to a single weekly pattern.
 */
function _buildBlocksFromAvailableEvents(events) {
  // The same event can be in two of the chosen calendars: one block each.
  const seenKeys = new Set();
  const blocks = [];

  for (const event of events) {
    const startStr = event.start.dateTime;
    const endStr   = event.end.dateTime;

    // Snap to the slot marks exactly like "busy" mode does: a raw 14:15 event
    // used to become a 14:15 block, the UI offered 14:15 / 15:15 slots, the
    // student paid, and createSession refused the booking (INVALID_TIMES).
    const rawStart = startStr.substring(11, 16);
    const rawEnd   = endStr.substring(11, 16);
    if (rawStart >= rawEnd) continue;
    const snapped = snapIntervalToSlotMarks({ start: hhmm2min(rawStart), end: hhmm2min(rawEnd) });
    if (!snapped) continue;
    const startTime = min2hhmm(snapped.start);
    const endTime   = min2hhmm(snapped.end);

    const [year, month, day] = startStr.substring(0, 10).split('-').map(Number);
    const dayOfWeek = new Date(year, month - 1, day).getDay();
    const isRecurring = Boolean(event.recurringEventId);

    if (isRecurring) {
      const key = `${dayOfWeek}-${startTime}-${endTime}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      blocks.push({
        dayOfWeek,
        startTime:    new Date(`1970-01-01T${startTime}:00.000Z`),
        endTime:      new Date(`1970-01-01T${endTime}:00.000Z`),
        recurring:    true,
        specificDate: null,
        source:       'calendar_sync',
      });
    } else {
      const key = `${startStr.substring(0, 10)}-${startTime}-${endTime}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const specificDate = new Date(year, month - 1, day);
      blocks.push({
        dayOfWeek,
        startTime:    new Date(`1970-01-01T${startTime}:00.000Z`),
        endTime:      new Date(`1970-01-01T${endTime}:00.000Z`),
        recurring:    false,
        specificDate,
        source:       'calendar_sync',
      });
    }
  }

  return blocks;
}

// ===== "BUSY" MODE: base blocks − Google events =====

/** How far ahead the sync materializes availability (both modes read this window). */
export const SYNC_WINDOW_DAYS = 60;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;
const SLOT_MARKS = [...ALLOWED_SLOT_MINUTES].sort((a, b) => a - b);

function hhmm2min(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + (m || 0);
}

function min2hhmm(min) {
  const h = String(Math.floor(min / 60)).padStart(2, '0');
  const m = String(min % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/** Minutes since midnight of a block TIME (Prisma Date on 1970-01-01 UTC, or "HH:MM[:SS]"). */
function blockTimeToMinutes(value) {
  const ms = getMsSinceMidnight(value);
  return Number.isNaN(ms) ? NaN : Math.floor(ms / 60_000);
}

function isoToUtcMs(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function utcMsToIso(ms) {
  return new Date(ms).toISOString().substring(0, 10);
}

/** Every "YYYY-MM-DD" in [startIso, endIsoExclusive). */
function isoDateRange(startIso, endIsoExclusive) {
  const dates = [];
  for (let ms = isoToUtcMs(startIso); ms < isoToUtcMs(endIsoExclusive); ms += MS_PER_DAY) {
    dates.push(utcMsToIso(ms));
  }
  return dates;
}

/** "YYYY-MM-DD" of an instant as seen in the given IANA timezone. */
function zonedIsoDate(date, timeZone) {
  try {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().substring(0, 10);
  }
}

/**
 * Does this Google event block the tutor's time?
 *  - cancelled instances never do
 *  - events shown as "Free" (transparency: transparent) don't
 *  - invitations the tutor declined don't
 */
function isBusyEvent(event) {
  if (!event || event.status === 'cancelled') return false;
  if (event.transparency === 'transparent') return false;
  const self = Array.isArray(event.attendees) ? event.attendees.find((a) => a?.self) : null;
  if (self?.responseStatus === 'declined') return false;
  return true;
}

/**
 * Index busy events by local date ("YYYY-MM-DD" → [{ start, end }] in minutes).
 *
 * `start.dateTime`/`end.dateTime` are expected in the tutor's timezone (see
 * `listEvents` with `timeZone`). Timed events that cross midnight are split per
 * day; all-day events (`start.date`, exclusive `end.date`) block whole days.
 *
 * @param {Array} events
 * @returns {Map<string, Array<{ start: number, end: number }>>}
 */
export function collectBusyIntervalsByDate(events) {
  const byDate = new Map();
  const add = (iso, start, end) => {
    if (!(end > start)) return;
    if (!byDate.has(iso)) byDate.set(iso, []);
    byDate.get(iso).push({ start, end });
  };

  for (const event of events ?? []) {
    if (!isBusyEvent(event)) continue;

    if (event.start?.dateTime && event.end?.dateTime) {
      const startIso = event.start.dateTime.substring(0, 10);
      const endIso = event.end.dateTime.substring(0, 10);
      const startMin = hhmm2min(event.start.dateTime.substring(11, 16));
      const endMin = hhmm2min(event.end.dateTime.substring(11, 16));

      if (startIso === endIso) {
        add(startIso, startMin, endMin);
        continue;
      }
      if (startIso > endIso) continue; // malformed

      add(startIso, startMin, MINUTES_PER_DAY);
      for (const iso of isoDateRange(utcMsToIso(isoToUtcMs(startIso) + MS_PER_DAY), endIso)) {
        add(iso, 0, MINUTES_PER_DAY);
      }
      add(endIso, 0, endMin);
    } else if (event.start?.date) {
      const endIso = event.end?.date ?? utcMsToIso(isoToUtcMs(event.start.date) + MS_PER_DAY);
      for (const iso of isoDateRange(event.start.date, endIso)) {
        add(iso, 0, MINUTES_PER_DAY);
      }
    }
  }

  return byDate;
}

/**
 * Join the intervals that overlap: a one-time block on top of the weekly hours
 * must not publish the same hour twice. Back-to-back ones stay separate.
 */
function mergeOverlapping(intervals) {
  const merged = [];
  for (const interval of [...intervals].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && interval.start < last.end) last.end = Math.max(last.end, interval.end);
    else merged.push({ ...interval });
  }
  return merged;
}

/** Subtract a list of busy intervals from a base interval (minutes). */
function subtractBusyIntervals(base, busyList) {
  let free = [{ start: base.start, end: base.end }];

  for (const busy of busyList) {
    const next = [];
    for (const interval of free) {
      if (busy.end <= interval.start || busy.start >= interval.end) {
        next.push(interval);
      } else {
        if (busy.start > interval.start) next.push({ start: interval.start, end: busy.start });
        if (busy.end < interval.end)     next.push({ start: busy.end,       end: interval.end });
      }
    }
    free = next;
  }

  return free;
}

function ceilToSlotMark(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const mark = SLOT_MARKS.find((x) => x >= m);
  return mark === undefined ? (h + 1) * 60 : h * 60 + mark;
}

function floorToSlotMark(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  let mark = 0;
  for (const x of SLOT_MARKS) if (x <= m) mark = x;
  return h * 60 + mark;
}

/**
 * Fit a free interval to the slot rules: both ends on an allowed minute mark and
 * at least one full 1h slot. Returns null when nothing bookable remains.
 *
 * @param {{ start: number, end: number }} interval minutes since midnight
 * @returns {{ start: number, end: number }|null}
 */
export function snapIntervalToSlotMarks(interval) {
  const start = ceilToSlotMark(interval.start);
  const end = floorToSlotMark(interval.end);
  return end - start >= SLOT_DURATION_MS / 60_000 ? { start, end } : null;
}

/**
 * "Busy" mode: subtract Google Calendar events from the tutor's base (manual)
 * blocks and return the remaining free time as one-time `calendar_sync` blocks,
 * one per date in the sync window. Pure — no DB access.
 *
 * @param {object} params
 * @param {Array}  params.baseBlocks  Manual availability rows (recurring or one-time)
 * @param {Array}  params.events      Google events (already filtered of cancelled ones)
 * @param {string} [params.timeZone]  Tutor's IANA timezone (dates are enumerated in it)
 * @param {Date}   [params.now]
 * @param {number} [params.days]
 * @returns {Array<{ dayOfWeek, startTime: Date, endTime: Date, recurring: false, specificDate: Date, source: 'calendar_sync' }>}
 */
export function deriveFreeBlocksFromBusyEvents({
  baseBlocks,
  events,
  timeZone = DEFAULT_TIMEZONE,
  now = new Date(),
  days = SYNC_WINDOW_DAYS,
}) {
  if (!Array.isArray(baseBlocks) || baseBlocks.length === 0) return [];

  const busyByDate = collectBusyIntervalsByDate(events);
  const firstDayMs = isoToUtcMs(zonedIsoDate(now, timeZone));
  const freeBlocks = [];

  for (let i = 0; i < days; i++) {
    const cursor = new Date(firstDayMs + i * MS_PER_DAY);
    const iso = cursor.toISOString().substring(0, 10);
    const dayOfWeek = cursor.getUTCDay();
    const busy = busyByDate.get(iso) ?? [];
    const dayBase = baseBlocks
      .filter((block) => blockAppliesToDate(block, iso, dayOfWeek))
      .map((block) => ({
        start: blockTimeToMinutes(block.startTime),
        end: blockTimeToMinutes(block.endTime),
      }))
      .filter((base) => base.end > base.start); // also drops NaN

    for (const base of mergeOverlapping(dayBase)) {
      for (const interval of subtractBusyIntervals(base, busy)) {
        const snapped = snapIntervalToSlotMarks(interval);
        if (!snapped) continue;
        freeBlocks.push({
          dayOfWeek,
          startTime:    new Date(`1970-01-01T${min2hhmm(snapped.start)}:00.000Z`),
          endTime:      new Date(`1970-01-01T${min2hhmm(snapped.end)}:00.000Z`),
          recurring:    false,
          specificDate: new Date(`${iso}T00:00:00.000Z`),
          source:       AVAILABILITY_SOURCE_CALENDAR_SYNC,
        });
      }
    }
  }

  return freeBlocks;
}

// ===== SCHEDULE CONFIG =====

export async function getSchedule(userId) {
  return availabilityRepo.findScheduleByUserId(userId);
}

/**
 * Get free availability slots for a tutor, excluding booked sessions.
 * Returns availability blocks, sessions, and the tutor's buffer time so the
 * frontend can exclude slots that would be rejected due to buffer overlap.
 *
 * Only PUBLISHED blocks are returned: in "busy" sync mode the manual blocks are
 * the base for the subtraction, not availability on their own.
 *
 * @param {string} userId - Tutor's user id (same as User.id)
 * @returns {Promise<{ availabilities: Array, bookedSessions: Array, bufferMinutes: number, maxSessionMinutes: number }>}
 */
export async function getFreeAvailabilityByUserId(userId) {
  const [blocks, sessions, schedule] = await Promise.all([
    availabilityRepo.findAvailabilityByUserId(userId),
    prisma.session.findMany({
      where: {
        tutorId: userId,
        status: { in: ['Pending', 'Accepted'] }, // Only active/upcoming sessions
        startTimestamp: { gte: new Date() }, // Future sessions only
      },
      select: {
        id: true,
        startTimestamp: true,
        endTimestamp: true,
        status: true,
      },
    }),
    availabilityRepo.findScheduleByUserId(userId),
  ]);

  return {
    availabilities: serializeAvailabilityRows(selectBookableBlocks(blocks, schedule)),
    bookedSessions: sessions,
    bufferMinutes: schedule?.bufferTime ?? 15,
    // Longest session this tutor accepts (60 / 90 / 120): the calendar offers up to it.
    maxSessionMinutes: maxSessionMinutesOf(schedule),
  };
}

/** Weekly manual blocks are the hours the events are subtracted from. */
function hasWeeklyHours(blocks) {
  return blocks.some(
    (b) => getBlockSource(b) === AVAILABILITY_SOURCE_MANUAL && b.recurring !== false,
  );
}

/**
 * Save what the calendar window asks: which calendars, what their events mean
 * and, the first time in "busy" mode, the hours the tutor could teach. Hours
 * the tutor already has are never overwritten: they edit them in the grid.
 *
 * @param {string} userId
 * @param {{ calendarIds: string[], mode: 'available'|'busy', workingHours?: { days: number[], startTime: string, endTime: string }|null }} settings
 * @throws Error with code WORKING_HOURS_REQUIRED | INVALID_WORKING_HOURS
 */
export async function saveCalendarSettings(userId, { calendarIds, mode, workingHours = null }) {
  const needsHours = mode === CALENDAR_SYNC_MODE_BUSY
    && !hasWeeklyHours(await availabilityRepo.findAvailabilityByUserId(userId));

  if (needsHours && !workingHours) {
    const err = new Error('Dinos entre qué horas podrías dar tutorías.');
    err.code = 'WORKING_HOURS_REQUIRED';
    throw err;
  }
  if (needsHours && workingHoursError(workingHours)) {
    const err = new Error('Elige al menos un día y una hora de fin posterior a la de inicio.');
    err.code = 'INVALID_WORKING_HOURS';
    throw err;
  }

  const ids = [...new Set(calendarIds)];
  // The mode goes first: in "busy" the hours are not published on their own,
  // so a failure in between never shows them with the events still in.
  await availabilityRepo.upsertSchedule(userId, {
    calendarSyncId: ids[0],
    calendarSyncIds: ids,
    calendarSyncMode: mode,
    calendarConnectedAt: new Date(),
  });

  if (needsHours) {
    await availabilityRepo.createWeeklyBlocks(userId, {
      days: [...new Set(workingHours.days)],
      startTime: new Date(`1970-01-01T${workingHours.startTime}:00.000Z`),
      endTime: new Date(`1970-01-01T${workingHours.endTime}:00.000Z`),
    });
  }
}

export async function upsertSchedule(userId, data) {
  // Validate numeric fields
  if (data.minBookingNotice !== undefined && data.minBookingNotice < 0) {
    throw new Error('minBookingNotice must be >= 0');
  }
  if (data.bufferTime !== undefined && data.bufferTime < 0) {
    throw new Error('bufferTime must be >= 0');
  }
  if (data.maxHoursPerDay !== undefined && data.maxHoursPerDay < 1) {
    throw new Error('maxHoursPerDay must be >= 1');
  }

  return availabilityRepo.upsertSchedule(userId, data);
}
