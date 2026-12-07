/**
 * Event announcement (Admin → Eventos → Crear anuncio): the single-image
 * Instagram post (1080×1350) that announces a repaso, with or without a QR.
 * Client- and server-safe: the page and the service share the facts derived
 * from the event, the limits of every text box and the publish schema.
 *
 * The design is the "infografía" post of the content-creator tool
 * (piezas/2026-11-21-repaso-eda-parcial-4-post and its -qr version).
 */

import { z } from 'zod';
import { utcToBogotaLocalInput } from '@/shared/utils/event-format';
import { eventSessionsOf, sessionsTotalHours } from '@/shared/events/event-sessions';

export const CANVAS = Object.freeze({ width: 1080, height: 1350 });
export const ORIGIN = 'admin-anuncio';

// Public site: a QR printed on Instagram must open production, whatever the
// environment that generated it.
export const PUBLIC_SITE = 'https://calico-tutorias.com';
export const REPASOS_URL_TEXT = 'calico-tutorias.com/repasos';

// Icons a topic can carry (rendered with lucide-react in the canvas).
export const ICONS = Object.freeze([
  'grafo', 'arbol', 'lista', 'codigo', 'datos', 'tabla', 'formula',
  'grafica', 'quimica', 'atomo', 'balanza', 'ruta', 'libro', 'reloj',
]);

// Mascot poses copied to public/marca/mascota/ (content-creator catalogue:
// the ones that fit "repaso", "resolver ejercicios", "clases virtuales").
export const POSES = Object.freeze(['laptop', 'escribiendo', 'leyendo', 'gafas', 'graduado', 'celebrando']);

// Text limits: what fits in each box of the canvas at its font size.
export const LIMITS = Object.freeze({
  eyebrow: 40,
  acento: 14,
  temaTitulo: 34,
  temaDetalle: 48,
  tipoParcial: 70,
  horasTexto: 28,
  horaTexto: 34,
  modalidadTexto: 34,
  alt: 100,
  caption: 2200,
  hashtags: 5,
  title: 200,
});
export const MIN_TEMAS = 3;
export const MAX_TEMAS = 5;
export const MAX_DATE_CARDS = 3;

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WEEKDAYS = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];

/** Bogotá calendar day of an instant: { weekday: 'SÁB', day: '28', month: 'nov', iso: '2026-11-28' }. */
export function bogotaDay(instant) {
  const iso = utcToBogotaLocalInput(instant).slice(0, 10);
  const [y, m, d] = iso.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return { weekday, day: String(d), month: MONTHS[m - 1], iso };
}

const timeFmt = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' });
const formatHours = (h) => (Number.isInteger(h) ? String(h) : String(Math.round(h * 10) / 10).replace('.', ','));

/** Total hours of the repaso, or null when the event does not say. */
export function eventHours(event) {
  const sessions = eventSessionsOf(event);
  if (sessions) return sessionsTotalHours(sessions) || null;
  if (event.durationHours != null) return Number(event.durationHours) || null;
  if (event.timeTbc) return null; // day-only dates (00:00–23:59): not a duration
  const ms = new Date(event.endsAt) - new Date(event.startsAt);
  return Number.isFinite(ms) && ms > 0 ? ms / 3_600_000 : null;
}

/**
 * Everything the announcement shows that comes from the event itself, plus
 * the default text of the editable lines. Pure: same event, same facts.
 */
export function announcementFacts(event) {
  const sessions = eventSessionsOf(event);
  const days = (sessions ? sessions.map((s) => s.startsAt) : [event.startsAt]).map(bogotaDay);
  const hours = eventHours(event);
  const first = sessions ? sessions[0] : event;

  let horaTexto = 'Hora por confirmar';
  if (!event.timeTbc) {
    horaTexto = `${timeFmt.format(new Date(first.startsAt))} a ${timeFmt.format(new Date(first.endsAt))}`;
  }

  let modalidadTexto = 'Virtual';
  if (event.modality === 'InPerson') modalidadTexto = event.location ? `Presencial, ${event.location}` : 'Presencial';

  const earlyBird = event.earlyBirdPercent > 0 && event.earlyBirdSlots > 0
    ? { percent: Number(event.earlyBirdPercent), slots: Number(event.earlyBirdSlots) }
    : null;

  return {
    eventId: event.id,
    eventSlug: event.slug,
    title: event.title,
    description: event.description ?? '',
    course: event.course ? { code: event.course.code, name: event.course.name } : null,
    days,
    hours,
    timeTbc: Boolean(event.timeTbc),
    modality: event.modality,
    price: Number(event.price) || 0,
    earlyBird,
    isPublic: event.status === 'Published' && event.isListed !== false,
    defaults: {
      horasTexto: hours ? `${formatHours(hours)} ${hours === 1 ? 'hora' : 'horas'} de repaso` : 'Repaso',
      horaTexto,
      modalidadTexto,
    },
  };
}

/** Link the QR (and the caption) point to: the event page, tagged for analytics. */
export function eventQrUrl(eventSlug, ref = 'ig-anuncio') {
  return `${PUBLIC_SITE}/eventos/${eventSlug}?ref=${ref}`;
}

/** Piece slug: 2026-12-06-anuncio-<event slug>[-qr], within the 100-char slug limit. */
export function announcementSlug(eventSlug, { qr, today = new Date() }) {
  const date = bogotaDay(today).iso;
  const suffix = qr ? '-qr' : '';
  const base = `${date}-anuncio-${eventSlug}`.slice(0, 100 - suffix.length).replace(/-+$/, '');
  return `${base}${suffix}`;
}

/** Pose for an event when the admin does not pick one: stable per event. */
export function defaultPose(eventId = '') {
  let h = 0;
  for (const ch of String(eventId)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return POSES[h % POSES.length];
}

/** Sello text: "primeras 5 personas" / "primera persona". */
export function earlyBirdLine(slots) {
  return slots === 1 ? 'primera persona' : `primeras ${slots} personas`;
}

// ─── Copy rules (shared by the editor and the publish validation) ─────────

const HASHTAG_RE = /(^|\s)#[\p{L}\p{N}_]+/gu;
// Zero-width spaces/joiners, word joiner and BOM: the export linter's "caracteres invisibles".
const INVISIBLE = '[\\u200B-\\u200D\\u2060\\uFEFF]';
const hasInvisible = (text) => new RegExp(INVISIBLE, 'u').test(text);

export const countHashtags = (text) => (String(text).match(HASHTAG_RE) || []).length;

/** Problems a person must fix before publishing (Spanish, shown as is). */
export function copyProblems({ caption = '', alt = '' }) {
  const problems = [];
  if (!caption.includes('calico-tutorias.com')) problems.push('El caption debe mencionar calico-tutorias.com');
  if (countHashtags(caption) > LIMITS.hashtags) problems.push(`El caption tiene más de ${LIMITS.hashtags} hashtags`);
  if (caption.includes('\u2014') || alt.includes('\u2014')) problems.push('Quita las rayas (\u2014) del texto');
  if (hasInvisible(caption) || hasInvisible(alt)) problems.push('El texto tiene caracteres invisibles');
  return problems;
}

/** Light clean-up of model output: no em dashes, no invisible characters. */
export function tidyText(text) {
  return String(text ?? '')
    .replace(new RegExp(INVISIBLE, 'gu'), '')
    .replace(/\s*\u2014\s*/g, ', ')
    .trim();
}

const line = (max) => z.string().trim().min(1).max(max);

export const temaSchema = z.object({
  titulo: line(LIMITS.temaTitulo),
  detalle: z.string().trim().max(LIMITS.temaDetalle).default(''),
  icono: z.enum(ICONS),
});

/** What the editor sends to publish (besides the PNG). */
export const publishInputSchema = z.object({
  qr: z.boolean(),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/),
  title: line(LIMITS.title),
  caption: z.string().trim().min(1).max(LIMITS.caption),
  alt: line(LIMITS.alt),
  pose: z.enum(POSES),
  copy: z.object({
    eyebrow: line(LIMITS.eyebrow),
    acento: line(LIMITS.acento),
    temas: z.array(temaSchema).min(MIN_TEMAS).max(MAX_TEMAS),
    tipoParcial: line(LIMITS.tipoParcial),
    horasTexto: line(LIMITS.horasTexto),
    horaTexto: line(LIMITS.horaTexto),
    modalidadTexto: line(LIMITS.modalidadTexto),
  }),
}).superRefine((d, ctx) => {
  for (const message of copyProblems(d)) ctx.addIssue({ code: 'custom', message, path: ['caption'] });
});
