/**
 * Event Announcement Service — Admin → Eventos → Crear anuncio
 *
 * Builds the single-image Instagram post that announces a repaso:
 *   1. getAnnouncementDraft: facts from the event (days, hours, discount…),
 *      the default texts and the piece slug. No AI, no cost.
 *   2. generateAnnouncementCopy: ONE Claude call (structured output) that
 *      writes the eyebrow, the topics, the "Tipo parcial" line, the caption and
 *      the alt text from the event — never inventing topics or numbers.
 *   3. publishAnnouncement: the admin's browser renders the PNG and sends it
 *      here with the reviewed texts. The piece is stored like any piece of the
 *      content-creator tool (marketing_pieces + S3 source, so the tool can open
 *      it) and published to Admin → Posts with the same validation
 *      (marketing-piece.service publishPiece).
 */

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { Anthropic, announcementModel, getClaudeClient } from '../ai/claude';
import * as eventAdminService from './event-admin.service';
import * as pieceService from './marketing-piece.service';
import * as pieceRepo from '../repositories/marketing-piece.repository';
import { ADMIN_ACTIONS, logAction } from './admin-audit.service';
import {
  CANVAS, ICONS, LIMITS, MAX_TEMAS, MIN_TEMAS, ORIGIN, POSES, REPASOS_URL_TEXT,
  announcementFacts, announcementSlug, copyProblems, defaultPose, eventQrUrl, publishInputSchema, tidyText,
} from '@/shared/marketing/announcement';

export const MAX_PNG_BYTES = 4 * 1024 * 1024; // under Vercel's 4.5 MB request body limit
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function domainError(message, code, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

// ─── 1. Draft ────────────────────────────────────────────────────────────

/** Facts + defaults for the editor. */
export async function getAnnouncementDraft(eventId, { now = new Date() } = {}) {
  const event = await eventAdminService.getEventAdmin(eventId, { now });
  const facts = announcementFacts(event);
  return {
    facts,
    pose: defaultPose(event.id),
    slugs: {
      qr: announcementSlug(event.slug, { qr: true, today: now }),
      plain: announcementSlug(event.slug, { qr: false, today: now }),
    },
    qrUrl: eventQrUrl(event.slug),
  };
}

// ─── 2. Copy with Claude ─────────────────────────────────────────────────

// Sent to the API as JSON Schema. Lengths are asked for in the prompt and in
// the descriptions, not as constraints: a long line comes back editable with
// a counter instead of failing the whole call.
const copyOutputSchema = z.object({
  eyebrow: z.string().describe(`Línea corta sobre el titular, máximo ${LIMITS.eyebrow} caracteres. Ej.: "ISIS1225 · Parcial 4 · Grafos"`),
  acento: z.string().describe(`Nombre corto de la materia para el titular "Repaso de <acento>", máximo ${LIMITS.acento} caracteres. Ej.: "EDA", "Química", "IP"`),
  temas: z.array(z.object({
    titulo: z.string().describe(`Tema, máximo ${LIMITS.temaTitulo} caracteres`),
    detalle: z.string().describe(`Qué incluye ese tema, máximo ${LIMITS.temaDetalle} caracteres`),
    icono: z.enum(ICONS).describe('Ícono que mejor representa el tema'),
  })).describe(`Entre ${MIN_TEMAS} y ${MAX_TEMAS} temas, en el orden en que se repasan`),
  tipoParcial: z.string().describe(`Qué tan práctico es el repaso, máximo ${LIMITS.tipoParcial} caracteres. Ej.: "Ejercicios tipo parcial resueltos paso a paso"`),
  caption: z.string().describe('Caption completo para Instagram'),
  alt: z.string().describe(`Texto alternativo de la imagen, máximo ${LIMITS.alt} caracteres`),
});

const SYSTEM_PROMPT = `Escribes el texto del anuncio de un repaso de Calico, una plataforma de tutorías universitarias. Le hablamos a estudiantes de pregrado de la Universidad de los Andes, en español de Colombia. El anuncio es un post de una sola imagen en Instagram, con su caption, y busca que se inscriban al repaso.

Voz:
- De tú, cercana y directa, frases cortas. Di "estudiantes" y "tutores", nunca "usuarios".
- Sin palabras de hype ("increíble", "revolucionario", "el mejor", "no te lo pierdas", "imperdible").
- Nunca uses la raya (—). Usa comas, dos puntos o punto.
- No suenes a algo oficial de la universidad: no hay relación formal con ella.

Datos:
- Usa solo lo que viene en los datos del evento. Los temas salen de la descripción y del título, nunca de lo que sabes de la materia.
- No inventes cifras (número de ejercicios, simulacros, estudiantes, notas, horas). Si la descripción no trae un número, no pongas ninguno.
- Si la descripción no alcanza para ${MIN_TEMAS} temas, escribe solo los que tenga, aunque sean menos.

Caption, en este orden:
1. Una primera línea que funcione sola antes del "... más": la materia o el parcial y las fechas.
2. Si hay descuento a los primeros, una línea con el porcentaje y para cuántas personas.
3. Qué se repasa, con una lista corta de los temas.
4. Cómo es el repaso (modalidad, horas, si la hora está por confirmar) solo con lo que dicen los datos.
5. La invitación a inscribirse: "Escanea el QR de la imagen o entra a ${REPASOS_URL_TEXT}" cuando el anuncio lleva QR, o "Inscríbete en ${REPASOS_URL_TEXT}" cuando no. Después, el enlace directo al evento que viene en los datos.
6. "Compártelo con tu grupo de estudio."
7. Entre 3 y 5 hashtags al final, en una sola línea.
El caption debe contener "calico-tutorias.com".

Texto alternativo: describe la imagen en una frase (materia, fechas, descuento si hay, QR si hay).`;

function promptFor(facts, { qr, directUrl }) {
  const data = {
    titulo_del_evento: facts.title,
    materia: facts.course,
    descripcion: facts.description,
    dias: facts.days.map((d) => `${d.weekday} ${d.day} ${d.month}`),
    horas_totales: facts.hours,
    hora_por_confirmar: facts.timeTbc,
    hora: facts.timeTbc ? null : facts.defaults.horaTexto,
    modalidad: facts.defaults.modalidadTexto,
    precio_cop: facts.price,
    descuento_primeros: facts.earlyBird,
    lleva_qr: qr,
    enlace_directo: directUrl,
  };
  return `Datos del evento (JSON):\n${JSON.stringify(data, null, 2)}\n\nEscribe el texto del anuncio.`;
}

/** Trim the model output to what the canvas can take (the editor shows counters for the rest). */
function tidyCopy(out) {
  const temas = (out.temas || [])
    .slice(0, MAX_TEMAS)
    .map((t) => ({ titulo: tidyText(t.titulo), detalle: tidyText(t.detalle), icono: ICONS.includes(t.icono) ? t.icono : 'libro' }))
    .filter((t) => t.titulo);
  return {
    eyebrow: tidyText(out.eyebrow),
    acento: tidyText(out.acento),
    temas,
    tipoParcial: tidyText(out.tipoParcial),
    caption: tidyText(out.caption).replace(/,\s*,/g, ','),
    alt: tidyText(out.alt),
  };
}

/**
 * One Claude call. Throws AI_NOT_CONFIGURED (no API key), AI_REFUSED or
 * AI_ERROR; the route maps them to 503 / 502.
 */
export async function generateAnnouncementCopy(eventId, { qr = true, now = new Date() } = {}) {
  const client = getClaudeClient();
  if (!client) throw domainError('Falta configurar ANTHROPIC_API_KEY', 'AI_NOT_CONFIGURED');

  const { facts } = await getAnnouncementDraft(eventId, { now });
  const directUrl = eventQrUrl(facts.eventSlug, 'ig-post');
  const model = announcementModel();

  let response;
  try {
    response = await client.beta.messages.parse({
      model,
      max_tokens: 8000,
      // Copy is short and fully specified: low effort is enough.
      output_config: { effort: 'low', format: betaZodOutputFormat(copyOutputSchema) },
      // A safety decline is retried on a fallback model chosen by the API.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: promptFor(facts, { qr, directUrl }) }],
    });
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      console.error('[event-announcement] Claude API error:', err.status, err.message);
      throw domainError('Claude no respondió. Intenta de nuevo en un momento.', 'AI_ERROR');
    }
    throw err;
  }

  if (response.stop_reason === 'refusal') {
    throw domainError('Claude no quiso escribir este anuncio. Escríbelo a mano.', 'AI_REFUSED');
  }
  if (!response.parsed_output) {
    console.error('[event-announcement] unparseable output, stop_reason:', response.stop_reason);
    throw domainError('Claude devolvió un texto incompleto. Intenta de nuevo.', 'AI_ERROR');
  }

  const copy = tidyCopy(response.parsed_output);
  return {
    copy,
    problems: copyProblems(copy),
    usage: { model: response.model, inputTokens: response.usage?.input_tokens, outputTokens: response.usage?.output_tokens },
  };
}

// ─── 3. Publish ──────────────────────────────────────────────────────────

/** Width and height from the IHDR chunk, or null when the bytes are not a PNG. */
export function pngSize(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Source of the piece for the content-creator tool: a canvas holding the
 * rendered image, so the tool can open, export and republish it as is.
 */
export function buildSourceHtml({ title, alt }) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="../../templates/brand.css">
<!-- Creado en CalicoPage: Admin → Eventos → Crear anuncio. La imagen ya es el anuncio terminado.
     Para cambiar el texto o el diseño, vuelve a crearlo allá o rehaz la pieza aquí con la dirección "infografia". -->
<style>.anuncio { padding: 0; } .anuncio img { display: block; width: 100%; height: 100%; }</style>
</head>
<body>
<section class="lienzo lienzo--post anuncio" data-nombre="01" data-alt="${escapeHtml(alt)}">
  <img src="img/anuncio.png" alt="${escapeHtml(alt)}">
</section>
</body>
</html>
`;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function parseInput(input) {
  const parsed = publishInputSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw domainError(issue?.message ?? 'Datos inválidos', 'VALIDATION_ERROR', { field: issue?.path?.join('.') });
  }
  return parsed.data;
}

/**
 * Store the piece and publish it to Admin → Posts.
 * @param {{ adminId: string, adminEmail?: string, eventId: string, input: object, png: Buffer, request?: Request, now?: Date }} args
 * @returns {Promise<{ slug: string, publishedAt: Date, created: boolean }>}
 */
export async function publishAnnouncement({ adminId, adminEmail, eventId, input, png, request, now = new Date() }) {
  const data = parseInput(input);

  if (!Buffer.isBuffer(png) || png.length === 0) throw domainError('Falta la imagen del anuncio', 'VALIDATION_ERROR', { field: 'png' });
  if (png.length > MAX_PNG_BYTES) throw domainError('La imagen pesa más de 4 MB', 'PAYLOAD_TOO_LARGE');
  const size = pngSize(png);
  if (!size || size.width !== CANVAS.width || size.height !== CANVAS.height) {
    throw domainError(`La imagen debe ser un PNG de ${CANVAS.width}×${CANVAS.height}`, 'VALIDATION_ERROR', { field: 'png' });
  }

  const { facts } = await getAnnouncementDraft(eventId, { now });
  if (data.qr && !facts.isPublic) {
    throw domainError('El evento no está publicado y visible: el QR llevaría a una página que nadie puede ver', 'INVALID_STATE');
  }
  if (!data.slug.includes(facts.eventSlug.slice(0, 20))) {
    throw domainError('El nombre de la pieza no corresponde a este evento', 'VALIDATION_ERROR', { field: 'slug' });
  }

  // Same slug again = the same announcement, republished (e.g. after fixing a
  // typo). Anything else with that slug is someone else's piece: never touch it.
  const existing = await pieceRepo.findPiece(data.slug);
  if (existing && (existing.meta?.origen !== ORIGIN || existing.meta?.eventId !== eventId)) {
    throw domainError('Ya existe otra pieza con ese nombre', 'CONFLICT');
  }

  const html = Buffer.from(buildSourceHtml({ title: data.title, alt: data.alt }), 'utf8');
  await Promise.all([
    pieceRepo.putObject(pieceRepo.srcKey(data.slug, 'index.html'), html, 'text/html; charset=utf-8'),
    pieceRepo.putObject(pieceRepo.srcKey(data.slug, 'img/anuncio.png'), png, 'image/png'),
    pieceRepo.putObject(pieceRepo.postKey(data.slug, '01.png'), png, 'image/png'),
  ]);

  const actor = { sub: adminId };
  const qrUrl = data.qr ? eventQrUrl(facts.eventSlug) : null;
  const meta = {
    ...(existing?.meta ?? {}),
    titulo: data.title,
    tema: `Anuncio del repaso "${facts.title}"`,
    tipo: 'publicacion',
    unica: true,
    cantidad: 1,
    audiencia: 'estudiantes',
    objetivo: 'promocionar',
    estilo: 'infografia',
    origen: ORIGIN,
    eventId,
    eventSlug: facts.eventSlug,
    qr: qrUrl ? [{ archivo: null, legible: true, texto: qrUrl, generado: true }] : [],
    anuncio: { ...data.copy, pose: data.pose, qr: data.qr },
    creadaEn: existing?.meta?.creadaEn ?? now.toISOString(),
    historial: [
      ...(Array.isArray(existing?.meta?.historial) ? existing.meta.historial : []),
      {
        rol: 'persona',
        autor: adminEmail || adminId,
        fecha: now.toISOString(),
        texto: existing ? 'Anuncio actualizado desde Admin → Eventos' : 'Anuncio creado desde Admin → Eventos',
      },
    ],
  };

  const saved = await pieceService.savePiece(data.slug, {
    baseVersion: existing ? existing.version : 0,
    title: data.title,
    type: 'publicacion',
    style: 'infografia',
    caption: data.caption,
    meta,
    files: [
      { path: 'index.html', size: html.length, sha256: sha256(html) },
      { path: 'img/anuncio.png', size: png.length, sha256: sha256(png) },
    ],
  }, actor);

  const { publishedAt } = await pieceService.publishPiece(data.slug, {
    manifest: {
      version: 1,
      slug: data.slug,
      title: data.title,
      format: 'post',
      caption: data.caption,
      coverAlt: data.alt,
      createdAt: meta.creadaEn,
      files: [{ name: '01.png', width: CANVAS.width, height: CANVAS.height }],
    },
    sizes: { '01.png': png.length },
  }, actor);

  await logAction({
    adminId,
    action: ADMIN_ACTIONS.MARKETING_POST_PUBLISH,
    targetType: 'marketing_post',
    targetId: data.slug,
    payload: { origen: ORIGIN, eventId, qr: data.qr, created: saved.created },
    request,
  });

  return { slug: data.slug, publishedAt, created: saved.created };
}

export const __testing = { copyOutputSchema, tidyCopy, promptFor, SYSTEM_PROMPT, POSES };
