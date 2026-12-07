/**
 * Shared zod field schemas + error mapping for the admin event routes.
 * Shapes only; the cross-field rules (dates, modality, pricing, tutors) are
 * checked by event-admin.service on the merged draft (event-rules.js).
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { EVENT_MAX_SESSIONS, EVENT_MIN_SESSIONS, EVENT_MAX_SESSION_HOURS } from '@/shared/events/event-sessions';

// null / '' are tried first: z.coerce.number() would turn them into 0.
const nullableInt = z.union([z.null(), z.literal(''), z.coerce.number().int()]).transform((v) => (v === '' ? null : v));
// Number or non-blank numeric string. '' / null / booleans are rejected
// instead of being coerced to 0 (an empty price must never mean "free").
const priceSchema = z
  .union([z.number(), z.string().trim().min(1, 'El precio es obligatorio')], { message: 'El precio es obligatorio' })
  .pipe(z.coerce.number().int().min(0).max(10_000_000));
// Minimum per tutor of a repaso (COP). null / '' = not set (hourly fallback).
const tutorMinPayoutSchema = z
  .union([z.null(), z.literal(''), z.coerce.number().int().min(0).max(10_000_000)])
  .transform((v) => (v === '' || v === 0 ? null : v));
// One day of a repaso split over several days (event-sessions.js); null = single session.
const sessionSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  durationHours: z.union([z.null(), z.coerce.number().positive().max(EVENT_MAX_SESSION_HOURS)]).optional().default(null),
});
const httpsUrl = z.string().trim().url().max(500).refine((u) => u.startsWith('https://'), 'El enlace debe empezar con https://');

export const eventFieldSchemas = {
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(1).max(5000),
  coverImageKey: z.union([z.string().startsWith('event-images/').max(200), z.null()]),
  courseId: z.union([z.string().uuid(), z.null()]),
  tutorIds: z.array(z.string().uuid()).min(1).max(10)
    .refine((ids) => new Set(ids).size === ids.length, 'Hay tutores repetidos'),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  timeTbc: z.boolean(),
  durationHours: z.union([z.null(), z.coerce.number().positive().max(12)]),
  sessions: z.union([z.null(), z.array(sessionSchema).min(EVENT_MIN_SESSIONS).max(EVENT_MAX_SESSIONS)]),
  modality: z.enum(['Virtual', 'InPerson']),
  autoMeet: z.boolean(),
  meetingUrl: z.union([httpsUrl, z.literal(''), z.null()]).transform((v) => (v === '' ? null : v)),
  whatsappUrl: z.union([httpsUrl, z.literal(''), z.null()]).transform((v) => (v === '' ? null : v)),
  location: z.union([z.string().trim().max(300), z.null()]),
  price: priceSchema,
  earlyBirdSlots: nullableInt,
  earlyBirdPercent: nullableInt,
  tutorMinPayout: tutorMinPayoutSchema,
  isListed: z.boolean(),
  requiresApproval: z.boolean(),
  tutorsUnpaid: z.boolean(),
};

/** Tutor pay on its own (PATCH /api/admin/events/[id]/tutor-pay): both fields, always. */
export const tutorPaySchema = z.object({
  tutorMinPayout: eventFieldSchemas.tutorMinPayout,
  tutorsUnpaid: eventFieldSchemas.tutorsUnpaid,
});

export const createEventSchema = z.object({
  ...eventFieldSchemas,
  coverImageKey: eventFieldSchemas.coverImageKey.optional(),
  courseId: eventFieldSchemas.courseId.optional().default(null),
  meetingUrl: eventFieldSchemas.meetingUrl.optional().default(null),
  whatsappUrl: eventFieldSchemas.whatsappUrl.optional().default(null),
  timeTbc: eventFieldSchemas.timeTbc.optional().default(false),
  durationHours: eventFieldSchemas.durationHours.optional().default(null),
  sessions: eventFieldSchemas.sessions.optional().default(null),
  location: eventFieldSchemas.location.optional().default(null),
  earlyBirdSlots: eventFieldSchemas.earlyBirdSlots.optional().default(null),
  earlyBirdPercent: eventFieldSchemas.earlyBirdPercent.optional().default(null),
  tutorMinPayout: eventFieldSchemas.tutorMinPayout.optional().default(null),
  isListed: eventFieldSchemas.isListed.optional().default(true),
  requiresApproval: eventFieldSchemas.requiresApproval.optional().default(false),
  tutorsUnpaid: eventFieldSchemas.tutorsUnpaid.optional().default(false),
});

export const updateEventSchema = z
  .object(Object.fromEntries(Object.entries(eventFieldSchemas).map(([k, s]) => [k, s.optional()])))
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada que actualizar' });

export const eventIdSchema = z.string().uuid('Identificador inválido');

export function invalidEventId() {
  return NextResponse.json({ success: false, error: 'Identificador inválido' }, { status: 400 });
}

/** First zod issue as a 400 (same shape as the coupon routes). */
export function invalidBody(parsed) {
  return NextResponse.json(
    { success: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' },
    { status: 400 },
  );
}

const STATUS_BY_CODE = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  PRICE_LOCKED: 409,
  INVALID_STATE: 409,
  REMINDER_COOLDOWN: 429,
  CALENDAR_ERROR: 502,
  EMAIL_TEMPLATE_NOT_CONFIGURED: 503,
  // Announcements (event-announcement.service)
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  AI_REFUSED: 422,
  AI_ERROR: 502,
  AI_NOT_CONFIGURED: 503,
};

/** Map a service error to an HTTP response; unknown errors become a 500. */
export function eventErrorResponse(err, routeTag) {
  const status = STATUS_BY_CODE[err?.code];
  if (status) {
    return NextResponse.json(
      { success: false, error: err.message, code: err.code, ...(err.rule ? { rule: err.rule } : {}), ...(err.field ? { field: err.field } : {}) },
      { status },
    );
  }
  console.error(`[${routeTag}]:`, err?.message);
  return NextResponse.json({ success: false, error: 'Error interno' }, { status: 500 });
}
