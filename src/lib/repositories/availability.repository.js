/**
 * Availability Repository
 * Handles database operations for availability blocks
 * (recurring weekly or one-time) and tutor schedule configuration.
 *
 * Models: Availability (dayOfWeek + time window, optional specificDate), Schedule (tutor preferences)
 */

import prisma from '../prisma';

// ===== AVAILABILITY =====

export async function findAvailabilityById(id) {
  return prisma.availability.findUnique({ where: { id } });
}

/**
 * Todos los bloques de un tutor. Sin límite por defecto: la lectura alimenta la
 * cuadrícula del tutor y lo que ven los estudiantes, y la validación de
 * solapamiento (`findOverlap`) no tiene límite. Un `take` aquí hacía que ambas
 * "vieran" datos distintos: bloques que existían (y bloqueaban la creación de
 * otro igual) pero nunca se pintaban. El volumen por tutor ya está acotado por
 * la ventana de 60 días de la sincronización con Google.
 *
 * @param {string} userId
 * @param {number} [limit] Solo para llamadores que de verdad quieran truncar.
 */
export async function findAvailabilityByUserId(userId, limit) {
  return prisma.availability.findMany({
    where: { userId },
    orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { specificDate: 'asc' }],
    ...(Number.isInteger(limit) && limit > 0 ? { take: limit } : {}),
  });
}

/**
 * Todos los bloques de varios tutores en una sola consulta (disponibilidad
 * conjunta de una materia). Mismo criterio que `findAvailabilityByUserId`.
 *
 * @param {string[]} userIds
 */
export async function findAvailabilityByUserIds(userIds) {
  if (!userIds?.length) return [];
  return prisma.availability.findMany({
    where: { userId: { in: userIds } },
    orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { specificDate: 'asc' }],
  });
}

export async function findAvailabilityByDay(userId, dayOfWeek) {
  return prisma.availability.findMany({
    where: { userId, dayOfWeek },
    orderBy: { startTime: 'asc' },
  });
}

/**
 * Check if a new block overlaps with existing ones for the same user.
 * - Recurring blocks are compared against other recurring blocks for the same dayOfWeek.
 * - One-time blocks are compared against other one-time blocks for the same specificDate.
 * - Only blocks of the same `source` count: the `calendar_sync` rows mirror
 *   (or, in busy mode, derive from) the manual ones, so they legitimately
 *   overlap them and are regenerated on every sync. Comparing across sources
 *   made a manual block collide with its own synced copy.
 * Returns the first conflicting block, or null if no overlap.
 *
 * @param {string} userId
 * @param {number} dayOfWeek
 * @param {Date} startTime
 * @param {Date} endTime
 * @param {string|null} excludeId - Block id to exclude from the check (for updates)
 * @param {{ recurring?: boolean, specificDate?: Date|null, source?: string }} options
 */
export async function findOverlap(userId, dayOfWeek, startTime, endTime, excludeId = null, options = {}) {
  const { recurring = true, specificDate = null, source = 'manual' } = options;

  const where = {
    userId,
    recurring,
    source,
    ...(excludeId ? { id: { not: excludeId } } : {}),
  };

  if (recurring) {
    where.dayOfWeek = dayOfWeek;
  } else {
    where.specificDate = specificDate;
  }

  const blocks = await prisma.availability.findMany({ where });

  return blocks.find((b) => b.startTime < endTime && b.endTime > startTime) || null;
}

export async function createAvailability(data) {
  return prisma.availability.create({
    data: {
      userId:       data.userId,
      dayOfWeek:    data.dayOfWeek,
      startTime:    data.startTime,
      endTime:      data.endTime,
      recurring:    data.recurring ?? true,
      specificDate: data.specificDate ?? null,
      label:        data.label ?? null,
    },
  });
}

export async function updateAvailability(id, data) {
  return prisma.availability.update({
    where: { id },
    data,
  });
}

export async function deleteAvailability(id) {
  await prisma.availability.delete({ where: { id } });
}

/**
 * Replace all recurring availability blocks for a user on a given day.
 * All created blocks are marked as recurring=true.
 * Deletes existing recurring blocks for that day, then creates the new ones atomically.
 */
export async function replaceAvailabilityForDay(userId, dayOfWeek, blocks) {
  const createOps = (blocks ?? []).map((b) =>
    prisma.availability.create({
      data: { userId, dayOfWeek, startTime: b.startTime, endTime: b.endTime, recurring: true, specificDate: null, source: 'manual' },
    })
  );

  const results = await prisma.$transaction([
    // Only replace manually-created recurring blocks; leave calendar_sync rows untouched
    prisma.availability.deleteMany({ where: { userId, dayOfWeek, recurring: true, source: 'manual' } }),
    ...createOps,
  ]);

  return results.slice(1);
}

/**
 * Delete all availability blocks for a user.
 */
export async function deleteAllByUser(userId) {
  await prisma.availability.deleteMany({ where: { userId } });
}

/**
 * Replace ALL availability blocks for a user across all days atomically.
 * Used by calendar sync to fully mirror what the calendar contains.
 *
 * Each block may carry { recurring, specificDate } to distinguish
 * weekly recurring slots from one-time slots.
 *
 * @param {string} userId
 * @param {Array<{ dayOfWeek: number, startTime: Date, endTime: Date, recurring?: boolean, specificDate?: Date|null }>} blocks
 * @returns {Promise<Array>} Created availability records
 */
export async function replaceAllAvailability(userId, blocks) {
  const createOps = (blocks ?? []).map((b) =>
    prisma.availability.create({
      data: {
        userId,
        dayOfWeek:    b.dayOfWeek,
        startTime:    b.startTime,
        endTime:      b.endTime,
        recurring:    b.recurring ?? true,
        specificDate: b.specificDate ?? null,
        source:       b.source ?? 'manual',
      },
    })
  );

  const results = await prisma.$transaction([
    prisma.availability.deleteMany({ where: { userId } }),
    ...createOps,
  ]);

  return results.slice(1);
}

/**
 * Delete every calendar-synced block (source='calendar_sync') for a user.
 * Used when the tutor disconnects Google Calendar: without a connection those
 * rows can never be refreshed and would linger as stale availability.
 *
 * @returns {Promise<number>} Number of deleted rows
 */
export async function deleteCalendarSyncedAvailability(userId) {
  const result = await prisma.availability.deleteMany({
    where: { userId, source: 'calendar_sync' },
  });
  return result.count;
}

/**
 * Replace only calendar-synced blocks (source='calendar_sync') for a user,
 * leaving manually-created blocks (source='manual') untouched.
 *
 * The lock serializes syncs of the same tutor (their own click, the daily cron
 * and the check before a booking can coincide): without it, both would delete
 * the old rows and both would insert, leaving every block twice.
 *
 * @returns {Promise<number>} Number of blocks written
 */
export async function replaceCalendarSyncedAvailability(userId, blocks) {
  const rows = (blocks ?? []).map((b) => ({
    userId,
    dayOfWeek:    b.dayOfWeek,
    startTime:    b.startTime,
    endTime:      b.endTime,
    recurring:    b.recurring ?? false,
    specificDate: b.specificDate ?? null,
    source:       'calendar_sync',
  }));

  await prisma.$transaction([
    prisma.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`calendar_sync:${userId}`}))`,
    prisma.availability.deleteMany({ where: { userId, source: 'calendar_sync' } }),
    prisma.availability.createMany({ data: rows }),
  ]);

  return rows.length;
}

/** Weekly manual blocks with the same hours on several days. */
export async function createWeeklyBlocks(userId, { days, startTime, endTime, label = null }) {
  await prisma.availability.createMany({
    data: days.map((dayOfWeek) => ({
      userId, dayOfWeek, startTime, endTime, label, recurring: true, specificDate: null, source: 'manual',
    })),
  });
}

// ===== SCHEDULE (tutor configuration) =====

export async function findScheduleByUserId(userId) {
  return prisma.schedule.findUnique({ where: { userId } });
}

/** Configuración de varios tutores; quien nunca la guardó no aparece. */
export async function findSchedulesByUserIds(userIds) {
  if (!userIds?.length) return [];
  return prisma.schedule.findMany({ where: { userId: { in: userIds } } });
}

/**
 * Approved, active tutors whose Google connection is alive and who chose what
 * to sync. The ones synced longest ago go first.
 *
 * @returns {Promise<string[]>} user ids
 */
export async function findTutorIdsToSync() {
  const schedules = await prisma.schedule.findMany({
    where: {
      OR: [{ calendarSyncId: { not: null } }, { calendarSyncIds: { isEmpty: false } }],
      user: {
        isTutorApproved: true,
        isActive: true,
        googleCalendarCredential: { is: { revokedAt: null } },
      },
    },
    select: { userId: true },
    orderBy: { calendarLastSyncedAt: { sort: 'asc', nulls: 'first' } },
  });
  return schedules.map((s) => s.userId);
}

export async function upsertSchedule(userId, data) {
  const updateFields = {};
  if (data.timezone !== undefined)          updateFields.timezone = data.timezone;
  if (data.autoAcceptSession !== undefined) updateFields.autoAcceptSession = data.autoAcceptSession;
  if (data.minBookingNotice !== undefined)  updateFields.minBookingNotice = data.minBookingNotice;
  if (data.maxHoursPerDay !== undefined)    updateFields.maxHoursPerDay = data.maxHoursPerDay;
  if (data.maxSessionMinutes !== undefined) updateFields.maxSessionMinutes = data.maxSessionMinutes;
  if (data.maxGroupSize !== undefined)      updateFields.maxGroupSize = data.maxGroupSize;
  if (data.acceptsPackages !== undefined)   updateFields.acceptsPackages = data.acceptsPackages;
  if (data.bufferTime !== undefined)        updateFields.bufferTime = data.bufferTime;
  if (data.calendarSyncId !== undefined)    updateFields.calendarSyncId = data.calendarSyncId;
  if (data.calendarSyncIds !== undefined)   updateFields.calendarSyncIds = data.calendarSyncIds;
  if (data.calendarSyncMode !== undefined)  updateFields.calendarSyncMode = data.calendarSyncMode;
  if (data.calendarConnectedAt !== undefined)  updateFields.calendarConnectedAt = data.calendarConnectedAt;
  if (data.calendarLastSyncedAt !== undefined) updateFields.calendarLastSyncedAt = data.calendarLastSyncedAt;
  if (data.calendarLastSyncOk !== undefined)   updateFields.calendarLastSyncOk = data.calendarLastSyncOk;

  return prisma.schedule.upsert({
    where: { userId },
    update: updateFields,
    create: {
      userId,
      timezone:          data.timezone ?? 'America/Bogota',
      autoAcceptSession: data.autoAcceptSession ?? false,
      minBookingNotice:  data.minBookingNotice ?? 24,
      maxHoursPerDay:    data.maxHoursPerDay ?? 5,
      maxSessionMinutes: data.maxSessionMinutes ?? 120,
      maxGroupSize:      data.maxGroupSize ?? 6,
      acceptsPackages:   data.acceptsPackages ?? true,
      bufferTime:        data.bufferTime ?? 15,
      calendarSyncId:    data.calendarSyncId ?? null,
      calendarSyncIds:   data.calendarSyncIds ?? [],
      calendarSyncMode:  data.calendarSyncMode ?? 'available',
      calendarConnectedAt:  data.calendarConnectedAt ?? null,
      calendarLastSyncedAt: data.calendarLastSyncedAt ?? null,
      calendarLastSyncOk:   data.calendarLastSyncOk ?? null,
    },
  });
}

export async function deleteSchedule(userId) {
  await prisma.schedule.delete({ where: { userId } }).catch((e) => {
    if (e.code !== 'P2025') throw e; // Ignore "not found"
  });
}
