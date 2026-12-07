/**
 * @jest-environment node
 *
 * Event announcement (Admin → Eventos → Crear anuncio):
 *   - facts derived from the event (shared/marketing/announcement.js)
 *   - the brand rules on the copy
 *   - generateAnnouncementCopy: one Claude call, errors mapped to domain codes
 *   - publishAnnouncement: validation, slug ownership, piece save + publish
 */

jest.mock('@/lib/services/event-admin.service', () => ({ getEventAdmin: jest.fn() }));
jest.mock('@/lib/services/marketing-piece.service', () => ({ savePiece: jest.fn(), publishPiece: jest.fn() }));
jest.mock('@/lib/repositories/marketing-piece.repository', () => ({
  findPiece: jest.fn(),
  putObject: jest.fn().mockResolvedValue(undefined),
  srcKey: (slug, path) => `marketing-pieces/${slug}/src/${path}`,
  postKey: (slug, name) => `marketing-posts/${slug}/${name}`,
}));
jest.mock('@/lib/services/admin-audit.service', () => ({
  logAction: jest.fn().mockResolvedValue(null),
  ADMIN_ACTIONS: { MARKETING_POST_PUBLISH: 'MARKETING_POST_PUBLISH' },
}));
jest.mock('@/lib/ai/claude', () => {
  class APIError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  return {
    getClaudeClient: jest.fn(),
    announcementModel: () => 'claude-opus-5-5',
    Anthropic: { APIError },
  };
});

const eventAdminService = require('@/lib/services/event-admin.service');
const pieceService = require('@/lib/services/marketing-piece.service');
const pieceRepo = require('@/lib/repositories/marketing-piece.repository');
const { logAction } = require('@/lib/services/admin-audit.service');
const claude = require('@/lib/ai/claude');
const service = require('@/lib/services/event-announcement.service');
const {
  announcementFacts, announcementSlug, copyProblems, eventQrUrl, tidyText, defaultPose, POSES,
} = require('@/shared/marketing/announcement');

const NOW = new Date('2026-12-06T15:00:00Z');
const EVENT_ID = '11111111-1111-4111-8111-111111111111';

function event(overrides = {}) {
  return {
    id: EVENT_ID,
    slug: 'repaso-parcial-4-eda-a89h',
    title: 'Repaso Parcial 4 EDA',
    description: 'Grafos, BFS y DFS, orden topológico, Prim lazy y eager, Dijkstra.',
    course: { code: 'ISIS1225', name: 'Estructuras de Datos y Algoritmos' },
    // Sáb 28 y dom 29 de nov (Bogotá), hora por confirmar, 3 h cada día.
    startsAt: '2026-11-28T05:00:00.000Z',
    endsAt: '2026-11-30T04:59:00.000Z',
    timeTbc: true,
    durationHours: null,
    sessions: [
      { startsAt: '2026-11-28T05:00:00.000Z', endsAt: '2026-11-29T04:59:00.000Z', durationHours: 3 },
      { startsAt: '2026-11-29T05:00:00.000Z', endsAt: '2026-11-30T04:59:00.000Z', durationHours: 3 },
    ],
    modality: 'Virtual',
    location: null,
    price: 40000,
    earlyBirdSlots: 5,
    earlyBirdPercent: 10,
    status: 'Published',
    isListed: true,
    ...overrides,
  };
}

/** Minimal valid PNG header with the given size (the service only reads IHDR). */
function png(width = 1080, height = 1350) {
  const buf = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

const CAPTION = '¿Parcial 4 de EDA? Repaso el sábado 28 y el domingo 29 de noviembre.\n\nInscríbete en calico-tutorias.com/repasos\n\n#EstructurasDeDatos #Grafos #Parciales';

function input(overrides = {}) {
  return {
    qr: true,
    slug: '2026-12-06-anuncio-repaso-parcial-4-eda-a89h-qr',
    title: 'Anuncio: Repaso Parcial 4 EDA',
    caption: CAPTION,
    alt: 'Repaso del parcial 4 de EDA, 28 y 29 de nov, con QR para inscribirse',
    pose: 'laptop',
    copy: {
      eyebrow: 'ISIS1225 · Parcial 4 · Grafos',
      acento: 'EDA',
      temas: [
        { titulo: 'Grafos y representaciones', detalle: 'Lista y matriz', icono: 'grafo' },
        { titulo: 'BFS y DFS', detalle: '', icono: 'arbol' },
        { titulo: 'Ruta más corta con Dijkstra', detalle: '', icono: 'ruta' },
      ],
      tipoParcial: 'Ejercicios tipo parcial resueltos paso a paso',
      horasTexto: '6 horas de repaso',
      horaTexto: 'Hora por confirmar',
      modalidadTexto: 'Virtual y queda grabado',
    },
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  eventAdminService.getEventAdmin.mockResolvedValue(event());
  pieceRepo.findPiece.mockResolvedValue(null);
  pieceService.savePiece.mockResolvedValue({ slug: 's', version: 1, created: true });
  pieceService.publishPiece.mockResolvedValue({ slug: 's', publishedAt: NOW, files: 1 });
});

// ─── Facts ───────────────────────────────────────────────────────────────

describe('announcementFacts', () => {
  it('test_should_derive_days_hours_and_discount_from_a_two_day_repaso', () => {
    const facts = announcementFacts(event());
    expect(facts.days.map((d) => `${d.weekday} ${d.day} ${d.month}`)).toEqual(['SÁB 28 nov', 'DOM 29 nov']);
    expect(facts.hours).toBe(6);
    expect(facts.defaults).toEqual({ horasTexto: '6 horas de repaso', horaTexto: 'Hora por confirmar', modalidadTexto: 'Virtual' });
    expect(facts.earlyBird).toEqual({ percent: 10, slots: 5 });
    expect(facts.isPublic).toBe(true);
  });

  it('test_should_show_the_time_range_and_no_seal_for_a_single_session_without_discount', () => {
    const facts = announcementFacts(event({
      sessions: null,
      timeTbc: false,
      startsAt: '2026-11-28T19:00:00.000Z', // 2:00 p. m. Bogotá
      endsAt: '2026-11-28T22:00:00.000Z',
      earlyBirdSlots: null,
      earlyBirdPercent: null,
      modality: 'InPerson',
      location: 'ML-603',
    }));
    expect(facts.days).toHaveLength(1);
    expect(facts.hours).toBe(3);
    expect(facts.defaults.horaTexto).toMatch(/^2:00.*p.*a 5:00.*p/);
    expect(facts.defaults.modalidadTexto).toBe('Presencial, ML-603');
    expect(facts.earlyBird).toBeNull();
  });

  it('test_should_not_treat_day_only_dates_as_a_duration_when_time_is_tbc', () => {
    const facts = announcementFacts(event({ sessions: null, durationHours: null }));
    expect(facts.hours).toBeNull();
    expect(facts.defaults.horasTexto).toBe('Repaso');
  });

  it('test_should_mark_a_draft_or_hidden_event_as_not_public', () => {
    expect(announcementFacts(event({ status: 'Draft' })).isPublic).toBe(false);
    expect(announcementFacts(event({ isListed: false })).isPublic).toBe(false);
  });
});

describe('slugs, links and poses', () => {
  it('test_should_build_dated_slugs_within_the_limit', () => {
    expect(announcementSlug('repaso-eda', { qr: true, today: NOW })).toBe('2026-12-06-anuncio-repaso-eda-qr');
    expect(announcementSlug('repaso-eda', { qr: false, today: NOW })).toBe('2026-12-06-anuncio-repaso-eda');
    const long = announcementSlug('x'.repeat(120), { qr: true, today: NOW });
    expect(long.length).toBeLessThanOrEqual(100);
    expect(long.endsWith('-qr')).toBe(true);
  });

  it('test_should_point_the_qr_to_production_with_a_ref', () => {
    expect(eventQrUrl('repaso-eda')).toBe('https://calico-tutorias.com/eventos/repaso-eda?ref=ig-anuncio');
  });

  it('test_should_pick_a_stable_pose_per_event', () => {
    expect(POSES).toContain(defaultPose(EVENT_ID));
    expect(defaultPose(EVENT_ID)).toBe(defaultPose(EVENT_ID));
  });
});

describe('copy rules', () => {
  it('test_should_require_the_site_and_at_most_five_hashtags', () => {
    expect(copyProblems({ caption: CAPTION, alt: 'x' })).toEqual([]);
    expect(copyProblems({ caption: 'Sin web', alt: 'x' })).toContain('El caption debe mencionar calico-tutorias.com');
    const many = `${CAPTION} #a #b #c`;
    expect(copyProblems({ caption: many, alt: 'x' })).toContain('El caption tiene más de 5 hashtags');
  });

  it('test_should_flag_and_clean_em_dashes_and_invisible_characters', () => {
    const dirty = `Repaso — EDA​ en calico-tutorias.com`;
    expect(copyProblems({ caption: dirty, alt: '' })).toHaveLength(2);
    expect(tidyText(dirty)).toBe('Repaso, EDA en calico-tutorias.com');
  });
});

// ─── Claude ──────────────────────────────────────────────────────────────

describe('generateAnnouncementCopy', () => {
  const parse = jest.fn();
  beforeEach(() => {
    parse.mockReset();
    claude.getClaudeClient.mockReturnValue({ beta: { messages: { parse } } });
  });

  it('test_should_fail_with_AI_NOT_CONFIGURED_without_an_api_key', async () => {
    claude.getClaudeClient.mockReturnValue(null);
    await expect(service.generateAnnouncementCopy(EVENT_ID, { now: NOW })).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED' });
  });

  it('test_should_send_the_event_facts_and_return_tidied_copy', async () => {
    parse.mockResolvedValue({
      stop_reason: 'end_turn',
      model: 'claude-opus-5-5',
      usage: { input_tokens: 1800, output_tokens: 700 },
      parsed_output: {
        eyebrow: 'ISIS1225 — Parcial 4',
        acento: 'EDA',
        temas: [{ titulo: 'BFS y DFS', detalle: 'Recorridos', icono: 'arbol' }],
        tipoParcial: 'Ejercicios tipo parcial',
        caption: CAPTION,
        alt: 'Repaso de EDA',
      },
    });

    const res = await service.generateAnnouncementCopy(EVENT_ID, { qr: false, now: NOW });

    const params = parse.mock.calls[0][0];
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.output_config.effort).toBe('low');
    expect(params.fallbacks).toBe('default');
    const sent = params.messages[0].content;
    expect(sent).toContain('Grafos, BFS y DFS');
    expect(sent).toContain('"lleva_qr": false');
    expect(sent).toContain('ref=ig-post');
    expect(res.copy.eyebrow).toBe('ISIS1225, Parcial 4');
    expect(res.problems).toEqual([]);
    expect(res.usage.inputTokens).toBe(1800);
  });

  it('test_should_map_refusals_and_api_errors_to_domain_codes', async () => {
    parse.mockResolvedValueOnce({ stop_reason: 'refusal', parsed_output: null });
    await expect(service.generateAnnouncementCopy(EVENT_ID, { now: NOW })).rejects.toMatchObject({ code: 'AI_REFUSED' });

    parse.mockRejectedValueOnce(new claude.Anthropic.APIError(529, 'overloaded'));
    await expect(service.generateAnnouncementCopy(EVENT_ID, { now: NOW })).rejects.toMatchObject({ code: 'AI_ERROR' });

    parse.mockResolvedValueOnce({ stop_reason: 'max_tokens', parsed_output: null });
    await expect(service.generateAnnouncementCopy(EVENT_ID, { now: NOW })).rejects.toMatchObject({ code: 'AI_ERROR' });
  });
});

// ─── Publish ─────────────────────────────────────────────────────────────

describe('publishAnnouncement', () => {
  const call = (overrides = {}) => service.publishAnnouncement({
    adminId: 'admin-1', adminEmail: 'admin@calico.test', eventId: EVENT_ID, input: input(), png: png(), now: NOW, ...overrides,
  });

  it('test_should_store_the_piece_and_publish_it_to_posts', async () => {
    const res = await call();

    expect(res).toEqual({ slug: input().slug, publishedAt: NOW, created: true });
    const keys = pieceRepo.putObject.mock.calls.map((c) => c[0]).sort();
    expect(keys).toEqual([
      `marketing-pieces/${input().slug}/src/img/anuncio.png`,
      `marketing-pieces/${input().slug}/src/index.html`,
      `marketing-posts/${input().slug}/01.png`,
    ]);

    const [slug, saved, actor] = pieceService.savePiece.mock.calls[0];
    expect(slug).toBe(input().slug);
    expect(actor).toEqual({ sub: 'admin-1' });
    expect(saved.baseVersion).toBe(0);
    expect(saved.meta).toMatchObject({ origen: 'admin-anuncio', eventId: EVENT_ID, estilo: 'infografia', unica: true });
    expect(saved.meta.qr[0].texto).toBe('https://calico-tutorias.com/eventos/repaso-parcial-4-eda-a89h?ref=ig-anuncio');
    expect(saved.files.map((f) => f.path)).toEqual(['index.html', 'img/anuncio.png']);
    expect(saved.files.every((f) => /^[a-f0-9]{64}$/.test(f.sha256))).toBe(true);

    const [, published] = pieceService.publishPiece.mock.calls[0];
    expect(published.manifest).toMatchObject({
      format: 'post', coverAlt: input().alt, files: [{ name: '01.png', width: 1080, height: 1350 }],
    });
    expect(published.sizes).toEqual({ '01.png': png().length });
    expect(logAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'MARKETING_POST_PUBLISH', targetId: input().slug }));
  });

  it('test_should_reject_an_image_that_is_not_a_1080x1350_png', async () => {
    await expect(call({ png: png(1080, 1920) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(call({ png: Buffer.from('not a png') })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(pieceRepo.putObject).not.toHaveBeenCalled();
  });

  it('test_should_reject_copy_that_breaks_the_brand_rules', async () => {
    await expect(call({ input: input({ caption: 'Inscríbete ya' }) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(call({ input: input({ alt: 'x'.repeat(101) }) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    const two = input();
    two.copy.temas = two.copy.temas.slice(0, 2);
    await expect(call({ input: two })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(pieceService.savePiece).not.toHaveBeenCalled();
  });

  it('test_should_refuse_a_qr_for_an_event_nobody_can_see', async () => {
    eventAdminService.getEventAdmin.mockResolvedValue(event({ status: 'Draft' }));
    await expect(call()).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(pieceRepo.putObject).not.toHaveBeenCalled();
  });

  it('test_should_never_overwrite_a_piece_it_did_not_create', async () => {
    pieceRepo.findPiece.mockResolvedValue({ version: 3, meta: { titulo: 'Otra pieza' } });
    await expect(call()).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(pieceRepo.putObject).not.toHaveBeenCalled();
  });

  it('test_should_update_its_own_announcement_on_republish', async () => {
    pieceRepo.findPiece.mockResolvedValue({
      version: 2,
      meta: { origen: 'admin-anuncio', eventId: EVENT_ID, creadaEn: '2026-12-01T00:00:00.000Z', historial: [{ texto: 'antes' }] },
    });
    await call();
    const [, saved] = pieceService.savePiece.mock.calls[0];
    expect(saved.baseVersion).toBe(2);
    expect(saved.meta.creadaEn).toBe('2026-12-01T00:00:00.000Z');
    expect(saved.meta.historial).toHaveLength(2);
  });

  it('test_should_reject_a_slug_of_another_event', async () => {
    await expect(call({ input: input({ slug: '2026-12-06-anuncio-otro-evento-qr' }) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('buildSourceHtml', () => {
  it('test_should_escape_the_title_and_alt_text', () => {
    const html = service.buildSourceHtml({ title: 'A <b>"x"</b>', alt: 'Q&A' });
    expect(html).toContain('<title>A &lt;b&gt;&quot;x&quot;&lt;/b&gt;</title>');
    expect(html).toContain('data-alt="Q&amp;A"');
    expect(html).toContain('src="img/anuncio.png"');
  });
});
