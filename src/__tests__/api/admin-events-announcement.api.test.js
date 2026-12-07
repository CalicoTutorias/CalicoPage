/**
 * @jest-environment node
 *
 * Admin → Eventos → Crear anuncio:
 *   GET  /api/admin/events/[id]/announcement
 *   POST /api/admin/events/[id]/announcement        (multipart: png + data)
 *   POST /api/admin/events/[id]/announcement/copy   (one Claude call)
 *
 * Security focus: every verb short-circuits on the guard; the event id is
 * validated before any service call; service codes map to HTTP statuses.
 */

jest.mock('@/lib/auth/guards', () => ({ requireAdminUser: jest.fn() }));
jest.mock('@/lib/ai/claude', () => ({ isClaudeConfigured: jest.fn(() => true) }));
jest.mock('@/lib/services/event-announcement.service', () => ({
  MAX_PNG_BYTES: 4 * 1024 * 1024,
  getAnnouncementDraft: jest.fn(),
  generateAnnouncementCopy: jest.fn(),
  publishAnnouncement: jest.fn(),
}));

const { NextResponse } = require('next/server');
const { requireAdminUser } = require('@/lib/auth/guards');
const { isClaudeConfigured } = require('@/lib/ai/claude');
const service = require('@/lib/services/event-announcement.service');
const { GET, POST } = require('@/app/api/admin/events/[id]/announcement/route');
const { POST: COPY } = require('@/app/api/admin/events/[id]/announcement/copy/route');

const ID = '11111111-1111-4111-8111-111111111111';
const ADMIN = { sub: 'admin-1', email: 'admin@calico.test', role: 'ADMIN' };
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const url = (suffix = '') => `http://localhost/api/admin/events/${ID}/announcement${suffix}`;

function domainError(code, message = code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function multipart({ data = { qr: true }, png = new Uint8Array([1, 2, 3]) } = {}) {
  const form = new FormData();
  if (png) form.append('png', new Blob([png], { type: 'image/png' }), 'anuncio.png');
  if (data !== undefined) form.append('data', typeof data === 'string' ? data : JSON.stringify(data));
  return new Request(url(), { method: 'POST', body: form });
}

const jsonPost = (body) => new Request(url('/copy'), {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

beforeEach(() => {
  jest.clearAllMocks();
  requireAdminUser.mockResolvedValue(ADMIN);
});

describe('guards and validation', () => {
  it('test_should_short_circuit_every_verb_when_guard_rejects', async () => {
    requireAdminUser.mockResolvedValue(NextResponse.json({ success: false }, { status: 403 }));

    expect((await GET(new Request(url()), ctx())).status).toBe(403);
    expect((await POST(multipart(), ctx())).status).toBe(403);
    expect((await COPY(jsonPost({ qr: true }), ctx())).status).toBe(403);
    expect(service.getAnnouncementDraft).not.toHaveBeenCalled();
    expect(service.publishAnnouncement).not.toHaveBeenCalled();
    expect(service.generateAnnouncementCopy).not.toHaveBeenCalled();
  });

  it('test_should_reject_an_invalid_event_id', async () => {
    expect((await GET(new Request(url()), ctx('nope'))).status).toBe(400);
    expect((await POST(multipart(), ctx('nope'))).status).toBe(400);
    expect((await COPY(jsonPost({}), ctx('nope'))).status).toBe(400);
  });
});

describe('GET draft', () => {
  it('test_should_return_the_draft_and_whether_claude_is_configured', async () => {
    service.getAnnouncementDraft.mockResolvedValue({ facts: { title: 'x' }, pose: 'laptop', slugs: {}, qrUrl: 'u' });
    isClaudeConfigured.mockReturnValue(false);

    const res = await GET(new Request(url()), ctx());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ success: true, pose: 'laptop', aiConfigured: false });
  });

  it('test_should_404_for_a_missing_event', async () => {
    service.getAnnouncementDraft.mockRejectedValue(domainError('NOT_FOUND', 'Evento no encontrado'));
    expect((await GET(new Request(url()), ctx())).status).toBe(404);
  });
});

describe('POST copy', () => {
  it('test_should_pass_the_qr_choice_and_return_the_copy', async () => {
    service.generateAnnouncementCopy.mockResolvedValue({ copy: { eyebrow: 'e' }, problems: [], usage: {} });
    const res = await COPY(jsonPost({ qr: false }), ctx());
    expect(res.status).toBe(200);
    expect(service.generateAnnouncementCopy).toHaveBeenCalledWith(ID, { qr: false });
  });

  it.each([
    ['AI_NOT_CONFIGURED', 503],
    ['AI_ERROR', 502],
    ['AI_REFUSED', 422],
  ])('test_should_map_%s_to_%i', async (code, status) => {
    service.generateAnnouncementCopy.mockRejectedValue(domainError(code));
    expect((await COPY(jsonPost({}), ctx())).status).toBe(status);
  });

  it('test_should_reject_a_non_boolean_qr', async () => {
    expect((await COPY(jsonPost({ qr: 'yes' }), ctx())).status).toBe(400);
  });
});

describe('POST publish', () => {
  it('test_should_publish_with_the_png_bytes_and_the_admin_from_the_jwt', async () => {
    service.publishAnnouncement.mockResolvedValue({ slug: 's', publishedAt: '2026-12-06T15:00:00.000Z', created: true });

    const res = await POST(multipart({ data: { qr: true, slug: 's' } }), ctx());
    expect(res.status).toBe(200);
    const args = service.publishAnnouncement.mock.calls[0][0];
    expect(args).toMatchObject({ adminId: 'admin-1', adminEmail: 'admin@calico.test', eventId: ID, input: { qr: true, slug: 's' } });
    expect(Buffer.isBuffer(args.png)).toBe(true);
    expect([...args.png]).toEqual([1, 2, 3]);
  });

  it('test_should_400_without_png_or_with_broken_json', async () => {
    expect((await POST(multipart({ png: null }), ctx())).status).toBe(400);
    expect((await POST(multipart({ data: '{nope' }), ctx())).status).toBe(400);
    expect(service.publishAnnouncement).not.toHaveBeenCalled();
  });

  it('test_should_413_for_an_image_over_4_mb', async () => {
    const res = await POST(multipart({ png: new Uint8Array(4 * 1024 * 1024 + 1) }), ctx());
    expect(res.status).toBe(413);
    expect(service.publishAnnouncement).not.toHaveBeenCalled();
  });

  it.each([
    ['VALIDATION_ERROR', 400],
    ['CONFLICT', 409],
    ['INVALID_STATE', 409],
    ['PAYLOAD_TOO_LARGE', 413],
  ])('test_should_map_%s_to_%i', async (code, status) => {
    service.publishAnnouncement.mockRejectedValue(domainError(code));
    expect((await POST(multipart(), ctx())).status).toBe(status);
  });

  it('test_should_hide_unknown_errors_behind_a_500', async () => {
    service.publishAnnouncement.mockRejectedValue(new Error('S3 exploded'));
    const res = await POST(multipart(), ctx());
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('Error interno');
  });
});
