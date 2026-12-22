/**
 * AdminEventService — frontend
 *
 * Admin CRUD and operations for events. Every method resolves to
 * `{ success, ...data, error, code, rule, field }` and never throws.
 *
 * Backend: /api/admin/events[/:id[/...]], /api/admin/events/image/presigned-url,
 *          /api/admin/events/:id/registrations/:registrationId/{approve,reject},
 *          /api/admin/events/:id/materials[/presigned-url|/from-post|/link|/:materialId],
 *          /api/admin/events/:id/attendance-link, /api/admin/events/:id/reviews/:reviewId,
 *          /api/admin/events/:id/announcement[/copy]
 */

import { authFetch, authFetchBlob } from '../authFetch';

import { API_URL as API_BASE_URL } from '@/config/api';
const BASE = `${API_BASE_URL}/admin/events`;

const send = (url, method, body) =>
  authFetch(url, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });

function shape({ ok, status, data }, fields = []) {
  if (ok && data?.success) {
    const out = { success: true };
    for (const f of fields) out[f] = data[f];
    return out;
  }
  return {
    success: false,
    // A 429 carries the bare code RATE_LIMITED as `error`: never pass it on as message text.
    error: status === 429 ? null : data?.error || null,
    code: data?.code,
    rule: data?.rule,
    field: data?.field,
    status,
  };
}

class AdminEventServiceClass {
  async list(filter) {
    const qs = filter ? `?filter=${encodeURIComponent(filter)}` : '';
    return shape(await authFetch(`${BASE}${qs}`), ['events']);
  }

  async get(id) {
    return shape(await authFetch(`${BASE}/${id}`), ['event', 'calendarWarning']);
  }

  async create(payload) {
    return shape(await send(BASE, 'POST', payload), ['event']);
  }

  async update(id, payload) {
    return shape(await send(`${BASE}/${id}`, 'PATCH', payload), ['event', 'calendarWarning']);
  }

  async remove(id) {
    return shape(await send(`${BASE}/${id}`, 'DELETE'));
  }

  async publish(id) {
    return shape(await send(`${BASE}/${id}/publish`, 'POST'), ['event']);
  }

  async cancel(id, reason) {
    return shape(await send(`${BASE}/${id}/cancel`, 'POST', { reason }), ['event']);
  }

  async remind(id) {
    return shape(await send(`${BASE}/${id}/remind`, 'POST'), ['sent', 'failed']);
  }

  async surveyReminder(id) {
    return shape(await send(`${BASE}/${id}/survey-reminder`, 'POST'), ['sent', 'failed', 'skipped']);
  }

  async registrations(id) {
    return shape(await authFetch(`${BASE}/${id}/registrations`), ['registrations']);
  }

  /** decision: 'approve' | 'reject' (events with requiresApproval). */
  async reviewRegistration(id, registrationId, decision) {
    return shape(
      await send(`${BASE}/${id}/registrations/${registrationId}/${decision}`, 'POST'),
      ['registration', 'emailSent'],
    );
  }

  /** Download the registrations CSV through a temporary <a download>. */
  async downloadRegistrationsCsv(id, slug) {
    const { ok, status, blob } = await authFetchBlob(`${BASE}/${id}/registrations?format=csv`);
    if (!ok || !blob) return { success: false, error: null, status };
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || id}-inscritos.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { success: true };
  }

  async payments(id) {
    return shape(await authFetch(`${BASE}/${id}/payments`), ['payments', 'totals']);
  }

  /** body = { amount? (partial), accountId, refundedAt, proofS3Key } — the refund's transfer. */
  async markRefunded(id, paymentId, body = {}) {
    return shape(await send(`${BASE}/${id}/payments/${paymentId}/refunded`, 'POST', body), ['payment']);
  }

  /** Survey results; `session` picks one session's survey on a multi-day repaso (default 0). */
  async survey(id, session = 0) {
    return shape(await authFetch(`${BASE}/${id}/survey?session=${session}`), ['results']);
  }

  /** Remove one review of the event from the tutor's public profile and rating. */
  async deleteReview(id, reviewId) {
    return shape(await send(`${BASE}/${id}/reviews/${reviewId}`, 'DELETE'));
  }

  /** Tutor pay on its own ({ tutorMinPayout, tutorsUnpaid }): also works on a finished event. */
  async updateTutorPay(id, payload) {
    return shape(await send(`${BASE}/${id}/tutor-pay`, 'PATCH', payload), ['event']);
  }

  /** Private link of a free event that already took place; the event carries its `attendanceCode`. */
  async openAttendanceLink(id) {
    return shape(await send(`${BASE}/${id}/attendance-link`, 'POST'), ['event']);
  }

  async closeAttendanceLink(id) {
    return shape(await send(`${BASE}/${id}/attendance-link`, 'DELETE'), ['event']);
  }

  async tutorPayouts(id) {
    return shape(await authFetch(`${BASE}/${id}/tutor-payouts`), ['payouts']);
  }

  async createTutorPayout(id, payload) {
    return shape(await send(`${BASE}/${id}/tutor-payouts`, 'POST', payload), ['payout']);
  }

  /** Facts, default texts and slugs for "Crear anuncio" (no AI call). */
  async announcement(id) {
    return shape(await authFetch(`${BASE}/${id}/announcement`), ['facts', 'pose', 'slugs', 'qrUrl', 'aiConfigured']);
  }

  /** One Claude call that writes the announcement texts. */
  async announcementCopy(id, { qr }) {
    return shape(await send(`${BASE}/${id}/announcement/copy`, 'POST', { qr }), ['copy', 'problems', 'usage']);
  }

  /** Store and publish the announcement: the rendered PNG plus the reviewed texts. */
  async publishAnnouncement(id, { png, data }) {
    const form = new FormData();
    form.append('png', png, 'anuncio.png');
    form.append('data', JSON.stringify(data));
    return shape(await authFetch(`${BASE}/${id}/announcement`, { method: 'POST', body: form }), ['slug', 'publishedAt', 'created']);
  }

  async materials(id) {
    return shape(await authFetch(`${BASE}/${id}/materials`), ['materials', 'rating']);
  }

  /** Use the PDF of a post as material, without copying it. */
  async attachPostMaterial(id, postSlug) {
    return shape(await send(`${BASE}/${id}/materials/from-post`, 'POST', { postSlug }), ['material']);
  }

  /** Add an external link (the recording, a Drive folder…) as material. */
  async addMaterialLink(id, { name, url }) {
    return shape(await send(`${BASE}/${id}/materials/link`, 'POST', { name, url }), ['material']);
  }

  async deleteMaterial(id, materialId) {
    return shape(await send(`${BASE}/${id}/materials/${materialId}`, 'DELETE'));
  }

  /**
   * Presign → PUT to S3 → register, for one study-material file. The PUT uses
   * the Content-Type the server signed (chosen from the extension, not
   * file.type, which browsers leave empty for .py / .ipynb).
   */
  async uploadMaterial(id, file) {
    if (!file) return { success: false, error: 'No se seleccionó archivo' };

    const presign = await send(`${BASE}/${id}/materials/presigned-url`, 'POST', {
      fileName: file.name,
      fileSize: file.size,
    });
    if (!presign.ok || !presign.data?.success) return shape(presign);

    const { uploadUrl, s3Key, contentType } = presign.data;
    try {
      const s3Res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType, 'x-amz-tagging': 'status=unconfirmed' },
        body: file,
      });
      if (!s3Res.ok) return { success: false, error: null, code: 'UPLOAD_FAILED', status: s3Res.status };
    } catch {
      return { success: false, error: null, code: 'UPLOAD_FAILED' };
    }

    return shape(await send(`${BASE}/${id}/materials`, 'POST', { s3Key, fileName: file.name }), ['material']);
  }

  /** Presign -> PUT to S3 (same flow as NewsService.uploadNewsImage). */
  async uploadCover(file) {
    if (!file) return { success: false, error: 'No se seleccionó archivo' };

    const presign = await send(`${BASE}/image/presigned-url`, 'POST', {
      mimeType: file.type,
      fileSize: file.size,
    });
    if (!presign.ok || !presign.data?.success) {
      return shape(presign);
    }

    const { uploadUrl, s3Key } = presign.data;
    try {
      const s3Res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type,
          'x-amz-tagging': 'status=unconfirmed',
        },
        body: file,
      });
      if (!s3Res.ok) {
        return { success: false, error: `La subida a S3 falló (${s3Res.status})` };
      }
    } catch (err) {
      return { success: false, error: err.message || 'Error de red al subir' };
    }

    return { success: true, s3Key };
  }
}

export const AdminEventService = new AdminEventServiceClass();
export default AdminEventService;
