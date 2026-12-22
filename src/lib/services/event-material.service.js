/**
 * Event Material Service
 * Study material of an event (spec: repasos with approval + material).
 *
 * Admin upload flow (same shape as the cover images):
 *   1. generateMaterialUploadUrl → presigned PUT under the event's folder
 *      (layout in src/shared/events/event-materials.js), tagged
 *      `status=unconfirmed` so lifecycle rules cull abandoned uploads.
 *   2. The browser PUTs the file straight to S3 (no Vercel body limit).
 *   3. registerMaterial → the key must be under this event's folder,
 *      headObject proves it exists, the row is stored and the tag flips to
 *      `confirmed`.
 *
 * Or, without uploading anything, attachPostDocument points the material at the
 * PDF of a post in Admin → Posts. There is a single object: it is not copied, it
 * lives in the posts bucket, and removing the material leaves it there. Publishing
 * the post again updates what students download; a post in use cannot be deleted
 * (marketing-post.service.deletePost).
 *
 * A material can also be an external link (addMaterialLink): the recording, a
 * Drive folder… There is no file: the row only stores the name and the URL.
 *
 * Students: the material of an event is available only to a Confirmed
 * registrant who has already answered the post-event survey (on a multi-day
 * repaso, the survey of every session that already ended: it locks again when
 * the next session ends, until its survey is answered); each download
 * is a presigned GET that expires in DOWNLOAD_URL_EXPIRY seconds. The
 * objects are private (no public-read bucket policy on event-materials/).
 * A link's URL comes in the (gated) list, and never expires: who can open it
 * once they have it depends on how it is shared where it lives.
 *
 * The same students may rate all the event's material, 1 to 5 stars (F8.8),
 * and change it later; the admin sees the average.
 *
 * Admin errors carry VALIDATION_ERROR (+ rule, field) / NOT_FOUND /
 * INVALID_STATE; student errors EVENT_NOT_FOUND / MATERIALS_LOCKED /
 * MATERIAL_NOT_FOUND / NO_MATERIALS / RATING_INVALID.
 */

import { randomUUID } from 'crypto';
import * as s3 from '../s3';
import * as eventRepo from '../repositories/event.repository';
import * as eventRegRepo from '../repositories/event-registration.repository';
import * as materialRepo from '../repositories/event-material.repository';
import * as ratingRepo from '../repositories/material-rating.repository';
import * as marketingPostRepo from '../repositories/marketing-post.repository';
import * as marketingPostService from './marketing-post.service';
import * as auditService from './admin-audit.service';
import {
  MATERIALS_PREFIX, MATERIAL_NAME_MAX, MATERIAL_TYPES, MAX_MATERIALS_PER_EVENT, MAX_MATERIAL_FILE_SIZE,
  cleanMaterialFileName as cleanFileName, cleanMaterialName as cleanName, materialDownloadName as downloadName,
  materialContentType, materialExtension, normalizeMaterialUrl, toKeySegment,
} from '@/shared/events/event-materials';
import { utcToBogotaLocalInput } from '@/shared/utils/event-format';
import { materialsUnlocked } from '@/shared/events/event-sessions';
import { isMaterialRating } from '@/shared/materials/material-rating';

const { ADMIN_ACTIONS } = auditService;

export const MATERIAL_ERROR = Object.freeze({
  LOCKED: 'MATERIALS_LOCKED',
  NOT_FOUND: 'MATERIAL_NOT_FOUND',
  NONE: 'NO_MATERIALS',
  RATING_INVALID: 'RATING_INVALID',
});

const UPLOAD_URL_EXPIRY = 900; // 15 min: a 100 MB upload on a slow connection
const DOWNLOAD_URL_EXPIRY = 300; // 5 min: the link is fetched on click
const ADMIN_DOWNLOAD_URL_EXPIRY = 900;

function domainError(message, code, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

const invalid = (message, rule, field) => domainError(message, 'VALIDATION_ERROR', { rule, field });

// ─── Keys and names ──────────────────────────────────────────────────────

/** `event-materials/{curso}/{YYYY-MM-DD}_{slug}/` for an event (with its course). */
export function eventMaterialFolder(event) {
  const course = toKeySegment(event.course?.code, 20) || 'sin-materia';
  const date = utcToBogotaLocalInput(event.startsAt).slice(0, 10);
  return `${MATERIALS_PREFIX}${course}/${date}_${event.slug}/`;
}

/** Full key for a new upload: the folder + key-safe name + random suffix. */
function buildMaterialKey(event, fileName) {
  const ext = materialExtension(fileName);
  const base = toKeySegment(fileName.slice(0, fileName.length - ext.length - 1)) || 'archivo';
  const suffix = randomUUID().replace(/-/g, '').slice(0, 6);
  return `${eventMaterialFolder(event)}${base}-${suffix}.${ext}`;
}

/**
 * True when `s3Key` is a file directly inside one of this event's folders.
 * The folder's course/date part may differ from today's (the event was edited
 * between presign and register), the `_{slug}` folder may not.
 */
function isEventMaterialKey(event, s3Key) {
  if (typeof s3Key !== 'string' || s3Key.includes('..') || !s3Key.startsWith(MATERIALS_PREFIX)) return false;
  const parts = s3Key.slice(MATERIALS_PREFIX.length).split('/');
  return parts.length === 3 && parts.every(Boolean) && parts[1].endsWith(`_${event.slug}`);
}

function assertAllowedFile(fileName, fileSize) {
  const name = cleanFileName(fileName);
  if (!name) throw invalid('El nombre del archivo es obligatorio', 'MATERIAL_NAME_REQUIRED', 'fileName');
  const contentType = materialContentType(name);
  if (!contentType) throw invalid(`Tipo de archivo no permitido: ${name}`, 'MATERIAL_TYPE_INVALID', 'fileName');
  if (!Number.isInteger(fileSize) || fileSize <= 0) {
    throw invalid('Tamaño de archivo inválido', 'MATERIAL_SIZE_INVALID', 'fileSize');
  }
  if (fileSize > MAX_MATERIAL_FILE_SIZE) {
    throw invalid('El archivo excede el límite de tamaño', 'MATERIAL_TOO_LARGE', 'fileSize');
  }
  return { name, contentType };
}

function serializeMaterial(m) {
  return {
    id: m.id,
    fileName: m.fileName,
    mimeType: m.mimeType,
    fileSize: m.fileSize,
    url: m.url ?? null,
    createdAt: m.createdAt,
  };
}

/** What the admin sees on top: whether the file belongs to a post. */
const serializeAdminMaterial = (m) => ({ ...serializeMaterial(m), postSlug: m.postSlug ?? null });

/** Name of a post's file inside the post's folder. */
const postFileName = (m) => m.s3Key.split('/').pop();

/** Where to get the material: a link as it is, a file presigned from the post's bucket or the main one. */
function materialDownloadUrl(m, expiresIn) {
  if (m.url) return m.url;
  const options = { downloadName: downloadName(m.fileName) };
  return m.postSlug
    ? marketingPostRepo.getFileUrl(m.postSlug, postFileName(m), expiresIn, options)
    : s3.generateDownloadUrl(m.s3Key, expiresIn, options);
}

// ─── Admin ───────────────────────────────────────────────────────────────

async function loadEvent(eventId) {
  const event = await eventRepo.findById(eventId);
  if (!event) throw domainError('Evento no encontrado', 'NOT_FOUND');
  return event;
}

/** Material is for a Published event (before or after it took place). */
function assertUploadable(event) {
  if (event.status !== 'Published') {
    throw domainError('Solo se puede agregar material a un evento publicado', 'INVALID_STATE');
  }
}

async function assertBelowLimit(eventId) {
  if ((await materialRepo.countByEvent(eventId)) >= MAX_MATERIALS_PER_EVENT) {
    throw invalid(`Un evento admite hasta ${MAX_MATERIALS_PER_EVENT} materiales`, 'MATERIAL_LIMIT', 'fileName');
  }
}

/**
 * Presigned PUT for one material file. The client must PUT with exactly the
 * returned `contentType` and the `x-amz-tagging: status=unconfirmed` header.
 * @returns {Promise<{ uploadUrl: string, s3Key: string, contentType: string }>}
 */
export async function generateMaterialUploadUrl({ eventId, fileName, fileSize }) {
  const event = await loadEvent(eventId);
  assertUploadable(event);
  const { name, contentType } = assertAllowedFile(fileName, fileSize);
  await assertBelowLimit(eventId);

  const s3Key = buildMaterialKey(event, name);
  const uploadUrl = await s3.generateUploadUrl(s3Key, contentType, {
    expiresIn: UPLOAD_URL_EXPIRY,
    contentLength: fileSize,
    tagging: 'status=unconfirmed',
  });
  return { uploadUrl, s3Key, contentType };
}

/** Store an uploaded file as material of the event. */
export async function registerMaterial({ adminId, eventId, s3Key, fileName, request }) {
  const event = await loadEvent(eventId);
  assertUploadable(event);
  if (!isEventMaterialKey(event, s3Key)) throw invalid('La clave del archivo no es válida', 'MATERIAL_KEY_INVALID', 's3Key');
  const name = cleanFileName(fileName);
  if (!name || materialExtension(name) !== materialExtension(s3Key)) {
    throw invalid('El nombre del archivo no coincide con el archivo subido', 'MATERIAL_NAME_REQUIRED', 'fileName');
  }
  await assertBelowLimit(eventId);

  let head;
  try {
    head = await s3.headObject(s3Key);
  } catch (err) {
    if (err.code === 'NOT_FOUND') throw invalid('El archivo no se encontró en S3 (¿se subió?)', 'MATERIAL_NOT_UPLOADED', 's3Key');
    throw err;
  }
  if (typeof head.contentLength === 'number' && head.contentLength > MAX_MATERIAL_FILE_SIZE) {
    throw invalid('El archivo excede el límite de tamaño', 'MATERIAL_TOO_LARGE', 'fileSize');
  }

  let material;
  try {
    material = await materialRepo.create({
      eventId,
      s3Key,
      fileName: name,
      mimeType: materialContentType(s3Key),
      fileSize: Number(head.contentLength) || 0,
      createdById: adminId,
    });
  } catch (err) {
    if (err?.code === 'P2002') throw invalid('Este archivo ya está registrado', 'MATERIAL_DUPLICATE', 's3Key');
    throw err;
  }

  // Fire-and-forget: confirmed objects are left alone by the lifecycle rule.
  s3.setObjectTags(s3Key, { status: 'confirmed' }).catch((err) => {
    console.warn(`[event-material] failed to confirm tag for ${s3Key}:`, err?.message);
  });

  await auditService.logAction({
    adminId,
    action: ADMIN_ACTIONS.EVENT_MATERIAL_UPLOAD,
    targetType: 'Event',
    targetId: eventId,
    payload: { slug: event.slug, materialId: material.id, fileName: name, s3Key, fileSize: material.fileSize },
    request,
  });

  return serializeMaterial(material);
}

/**
 * Use the PDF of a post as material of the event, without copying it. The file
 * is shown under the post's title.
 * @throws NOT_FOUND | INVALID_STATE | VALIDATION_ERROR (MATERIAL_LIMIT, MATERIAL_DUPLICATE)
 */
export async function attachPostDocument({ adminId, eventId, postSlug, request }) {
  const event = await loadEvent(eventId);
  assertUploadable(event);
  await assertBelowLimit(eventId);
  const document = await marketingPostService.getPostDocument(postSlug);
  const title = document.title.replace(/[\\/]/g, '-').slice(0, MATERIAL_NAME_MAX - 4);

  let material;
  try {
    material = await materialRepo.create({
      eventId,
      postSlug,
      s3Key: document.key,
      fileName: cleanFileName(`${title}.pdf`),
      mimeType: MATERIAL_TYPES.pdf,
      fileSize: document.size,
      createdById: adminId,
    });
  } catch (err) {
    if (err?.code === 'P2002') throw invalid('Este archivo ya está en el evento', 'MATERIAL_DUPLICATE', 'postSlug');
    throw err;
  }

  await auditService.logAction({
    adminId,
    action: ADMIN_ACTIONS.EVENT_MATERIAL_UPLOAD,
    targetType: 'Event',
    targetId: eventId,
    payload: { slug: event.slug, materialId: material.id, fileName: material.fileName, s3Key: material.s3Key, postSlug },
    request,
  });

  return serializeAdminMaterial(material);
}

/**
 * Add an external link as material of the event, shown under the given name.
 * @throws NOT_FOUND | INVALID_STATE | VALIDATION_ERROR
 *   (MATERIAL_LINK_NAME_REQUIRED, MATERIAL_URL_INVALID, MATERIAL_LIMIT, MATERIAL_DUPLICATE)
 */
export async function addMaterialLink({ adminId, eventId, name, url, request }) {
  const event = await loadEvent(eventId);
  assertUploadable(event);
  const fileName = cleanName(name);
  if (!fileName) throw invalid('El nombre del link es obligatorio', 'MATERIAL_LINK_NAME_REQUIRED', 'name');
  const href = normalizeMaterialUrl(url);
  if (!href) throw invalid('El enlace debe empezar con https://', 'MATERIAL_URL_INVALID', 'url');
  await assertBelowLimit(eventId);

  let material;
  try {
    material = await materialRepo.create({ eventId, url: href, fileName, createdById: adminId });
  } catch (err) {
    if (err?.code === 'P2002') throw invalid('Este link ya está en el evento', 'MATERIAL_DUPLICATE', 'url');
    throw err;
  }

  await auditService.logAction({
    adminId,
    action: ADMIN_ACTIONS.EVENT_MATERIAL_UPLOAD,
    targetType: 'Event',
    targetId: eventId,
    payload: { slug: event.slug, materialId: material.id, fileName, url: href },
    request,
  });

  return serializeAdminMaterial(material);
}

/** What students gave the event's material: { average (one decimal, null with none), count }. */
export async function getMaterialRatingSummary(eventId) {
  return ratingRepo.summary({ eventId });
}

/** Every material of the event, each with the URL to open it (presigned, for a file). */
export async function listMaterialsAdmin(eventId) {
  await loadEvent(eventId);
  const materials = await materialRepo.findByEvent(eventId);
  return Promise.all(materials.map(async (m) => ({
    ...serializeAdminMaterial(m),
    downloadUrl: await materialDownloadUrl(m, ADMIN_DOWNLOAD_URL_EXPIRY),
  })));
}

/**
 * Remove a material: the row first (students lose it at once), then the S3 object
 * (best-effort). A post's file is left in place: it belongs to the post. A link
 * has no object at all.
 */
export async function deleteMaterial({ adminId, eventId, materialId, request }) {
  const event = await loadEvent(eventId);
  const material = await materialRepo.findForEvent(eventId, materialId);
  if (!material) throw domainError('Material no encontrado', 'NOT_FOUND');

  await materialRepo.deleteById(material.id);
  if (material.s3Key && !material.postSlug) {
    try {
      await s3.deleteObject(material.s3Key);
    } catch (err) {
      console.warn(`[event-material] could not delete ${material.s3Key} from S3:`, err?.message);
    }
  }

  await auditService.logAction({
    adminId,
    action: ADMIN_ACTIONS.EVENT_MATERIAL_DELETE,
    targetType: 'Event',
    targetId: eventId,
    payload: { slug: event.slug, materialId, fileName: material.fileName, s3Key: material.s3Key, url: material.url },
    request,
  });

  return { id: materialId };
}

// ─── Students ────────────────────────────────────────────────────────────

/**
 * The event (by slug) if the user may download its material: a Confirmed
 * registration (approved, on approval events) with the survey of every ended
 * session submitted (the only survey, on a one-session event).
 */
async function loadUnlockedEvent(slug, userId, now) {
  const event = await eventRepo.findBySlug(slug);
  if (!event || event.status === 'Draft') throw domainError('EVENT_NOT_FOUND', 'EVENT_NOT_FOUND');
  const registration = await eventRegRepo.findViewerRegistration(event.id, userId);
  const answered = new Set((registration?.surveyResponses ?? []).map((r) => r.sessionIndex));
  if (registration?.status !== 'Confirmed' || !materialsUnlocked(event, answered, now)) {
    throw domainError(MATERIAL_ERROR.LOCKED, MATERIAL_ERROR.LOCKED);
  }
  return event;
}

/**
 * The event's materials (a link's URL, but none for a file: see
 * getMaterialDownloadUrl) and the student's own stars for them (null until rated).
 * @returns {Promise<{ materials: object[], myRating: number | null }>}
 */
export async function listMaterialsForStudent({ slug, userId, now = new Date() }) {
  const event = await loadUnlockedEvent(slug, userId, now);
  const [materials, myRating] = await Promise.all([
    materialRepo.findByEvent(event.id),
    ratingRepo.findRating({ eventId: event.id }, userId),
  ]);
  return { materials: materials.map(serializeMaterial), myRating };
}

/**
 * The student's 1-5 stars for ALL the event's material (not per file). Same
 * gate as the downloads; rating again changes it.
 * @returns {Promise<{ rating: number }>}
 */
export async function rateMaterials({ slug, userId, rating, now = new Date() }) {
  if (!isMaterialRating(rating)) throw domainError(MATERIAL_ERROR.RATING_INVALID, MATERIAL_ERROR.RATING_INVALID);
  const event = await loadUnlockedEvent(slug, userId, now);
  if (await materialRepo.countByEvent(event.id) === 0) throw domainError(MATERIAL_ERROR.NONE, MATERIAL_ERROR.NONE);

  const row = await ratingRepo.upsert({ eventId: event.id }, userId, rating);
  return { rating: row.rating };
}

/** @returns {Promise<{ url: string, fileName: string }>} a short-lived presigned download */
export async function getMaterialDownloadUrl({ slug, userId, materialId, now = new Date() }) {
  const event = await loadUnlockedEvent(slug, userId, now);
  const material = await materialRepo.findForEvent(event.id, materialId);
  if (!material) throw domainError(MATERIAL_ERROR.NOT_FOUND, MATERIAL_ERROR.NOT_FOUND);
  // Republishing a post can drop a file. Answer that here instead of handing out
  // a signed link that ends in an S3 error page.
  if (material.postSlug) {
    await marketingPostRepo.headFile(material.postSlug, postFileName(material)).catch((err) => {
      if (err.code === 'NOT_FOUND') throw domainError(MATERIAL_ERROR.NOT_FOUND, MATERIAL_ERROR.NOT_FOUND);
      throw err;
    });
  }
  const url = await materialDownloadUrl(material, DOWNLOAD_URL_EXPIRY);
  return { url, fileName: material.fileName };
}

/** Number of materials of an event (shown, locked or not, to its Confirmed registrants). */
export async function countMaterials(eventId) {
  return materialRepo.countByEvent(eventId);
}
