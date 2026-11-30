/**
 * Unit tests for src/lib/services/marketing-post.service.js
 * The S3-backed repository is mocked at the module boundary so the real
 * validation/sorting logic runs.
 */

jest.mock('@/lib/repositories/marketing-post.repository');
jest.mock('@/lib/repositories/marketing-piece.repository', () => ({ listAgendaBySlugs: jest.fn() }));
jest.mock('@/lib/repositories/event-material.repository', () => ({ findEventTitlesUsingPost: jest.fn() }));

const repo = require('@/lib/repositories/marketing-post.repository');
const pieceRepo = require('@/lib/repositories/marketing-piece.repository');
const materialRepo = require('@/lib/repositories/event-material.repository');
const service = require('@/lib/services/marketing-post.service');

function manifest(slug, overrides = {}) {
  return {
    version: 1,
    slug,
    title: `Post ${slug}`,
    format: 'carrusel',
    caption: 'Texto del post\ncalico-tutorias.com',
    createdAt: '2026-09-15T10:00:00.000Z',
    publishedAt: '2026-09-15T12:00:00.000Z',
    files: [
      { name: '01.png', width: 1080, height: 1350 },
      { name: '02.png', width: 1080, height: 1350 },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  repo.getFileUrl.mockImplementation(async (slug, name) => `https://signed/${slug}/${name}`);
  pieceRepo.listAgendaBySlugs.mockResolvedValue([]);
  materialRepo.findEventTitlesUsingPost.mockResolvedValue([]);
});

describe('listPosts', () => {
  it('test_should_return_valid_posts_newest_first_without_image_urls', async () => {
    repo.listSlugs.mockResolvedValue(['viejo', 'nuevo']);
    repo.findManifest.mockImplementation(async (slug) => (slug === 'viejo'
      ? manifest(slug, { publishedAt: '2026-01-01T00:00:00.000Z' })
      : manifest(slug)));

    const posts = await service.listPosts();

    expect(posts.map((p) => p.slug)).toEqual(['nuevo', 'viejo']);
    expect(posts[0]).toMatchObject({ title: 'Post nuevo', format: 'carrusel', kind: null, slideCount: 2 });
    // The list shows no previews: nothing is presigned for it.
    expect(posts[0]).not.toHaveProperty('cover');
    expect(repo.getFileUrl).not.toHaveBeenCalled();
  });

  it('test_should_list_published_pieces_from_the_database_without_reading_their_manifest', async () => {
    repo.listSlugs.mockResolvedValue(['de-la-base', 'solo-en-s3', 'sin-publicar']);
    pieceRepo.listAgendaBySlugs.mockResolvedValue([
      {
        slug: 'de-la-base', title: 'Repaso EDA', type: 'presentacion',
        createdAt: new Date('2026-11-20T10:00:00Z'), publishedAt: new Date('2026-11-21T10:00:00Z'),
        plannedFor: new Date('2026-11-22T00:00:00Z'), instagramPublishedAt: null, instagramPublishedBy: null,
      },
      // A piece whose publish never finished: only its manifest can tell.
      { slug: 'sin-publicar', title: 'Borrador', type: 'historia', createdAt: new Date('2026-11-25T10:00:00Z'), publishedAt: null },
    ]);
    repo.findManifest.mockImplementation(async (slug) => (slug === 'solo-en-s3' ? manifest(slug) : null));

    const posts = await service.listPosts();

    expect(posts.map((p) => p.slug)).toEqual(['de-la-base', 'solo-en-s3']);
    expect(posts[0]).toMatchObject({
      title: 'Repaso EDA', kind: 'presentacion', format: null, hasDocument: true,
      plannedFor: '2026-11-22', publishedAt: '2026-11-21T10:00:00.000Z',
    });
    // One S3 listing for the folders; the published piece costs no manifest read.
    expect(repo.findManifest).not.toHaveBeenCalledWith('de-la-base');
    expect(repo.findManifest).toHaveBeenCalledTimes(2);
  });

  it('test_should_skip_folders_without_manifest_or_with_invalid_one', async () => {
    repo.listSlugs.mockResolvedValue(['ok', 'sin-manifest', 'roto', 'formato-malo', 'Mal_Slug']);
    repo.findManifest.mockImplementation(async (slug) => {
      if (slug === 'sin-manifest') return null;
      if (slug === 'roto') throw new SyntaxError('Unexpected token');
      if (slug === 'formato-malo') return manifest(slug, { format: 'tiktok' });
      return manifest(slug);
    });

    const posts = await service.listPosts();

    expect(posts.map((p) => p.slug)).toEqual(['ok']);
    // Invalid slug never reaches S3
    expect(repo.findManifest).not.toHaveBeenCalledWith('Mal_Slug');
  });

  it('test_should_skip_manifest_whose_slug_does_not_match_its_folder', async () => {
    repo.listSlugs.mockResolvedValue(['carpeta-a']);
    repo.findManifest.mockResolvedValue(manifest('carpeta-b'));

    expect(await service.listPosts()).toEqual([]);
  });
});

function presentacion(slug, overrides = {}) {
  return manifest(slug, {
    format: 'presentacion',
    files: [
      { name: '01.png', width: 1920, height: 1080 },
      { name: '02.png', width: 1920, height: 1080 },
    ],
    document: { name: 'presentacion.pdf', pages: 2 },
    ...overrides,
  });
}

describe('presentations', () => {
  it('test_should_accept_presentation_with_pdf_document', async () => {
    repo.listSlugs.mockResolvedValue(['repaso']);
    repo.findManifest.mockResolvedValue(presentacion('repaso'));

    const [post] = await service.listPosts();

    expect(post).toMatchObject({ format: 'presentacion', slideCount: 2, hasDocument: true });
  });

  it('test_should_count_pdf_pages_and_accept_more_than_60_previews_in_a_presentation', async () => {
    const slides = (n) => Array.from({ length: n }, (_, i) => ({ name: `${String(i + 1).padStart(3, '0')}.png`, width: 1920, height: 1080 }));
    repo.listSlugs.mockResolvedValue(['repaso-largo', 'carrusel-largo']);
    repo.findManifest.mockImplementation(async (slug) => (slug === 'repaso-largo'
      ? presentacion(slug, { files: slides(127), document: { name: 'presentacion.pdf', pages: 127 } })
      : manifest(slug, { files: slides(61) })));

    const posts = await service.listPosts();

    // A presentation may have up to 200 previews; any other post is still capped at 60
    expect(posts.map((p) => p.slug)).toEqual(['repaso-largo']);
    expect(posts[0]).toMatchObject({ slideCount: 127, hasDocument: true });
  });

  it('test_should_reject_presentation_without_document_and_document_on_other_formats', async () => {
    repo.listSlugs.mockResolvedValue(['sin-pdf', 'carrusel-con-pdf', 'pdf-mal-nombre']);
    repo.findManifest.mockImplementation(async (slug) => {
      if (slug === 'sin-pdf') return presentacion(slug, { document: undefined });
      if (slug === 'carrusel-con-pdf') return manifest(slug, { document: { name: 'presentacion.pdf', pages: 2 } });
      return presentacion(slug, { document: { name: '../x.pdf', pages: 2 } });
    });

    expect(await service.listPosts()).toEqual([]);
  });

  it('test_should_return_document_in_detail', async () => {
    repo.findManifest.mockResolvedValue(presentacion('repaso'));
    const post = await service.getPost('repaso');
    expect(post.document).toEqual({ name: 'presentacion.pdf', pages: 2 });
  });

  it('test_should_serve_listed_pdf_with_content_type_and_nothing_else', async () => {
    repo.findManifest.mockResolvedValue(presentacion('repaso'));
    repo.getFile.mockResolvedValue({ body: 'stream' });

    await expect(service.getPostFile('repaso', 'presentacion.pdf'))
      .resolves.toEqual({ body: 'stream', contentType: 'application/pdf' });
    await expect(service.getPostFile('repaso', 'otro.pdf')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

function videoReel(slug, overrides = {}) {
  return manifest(slug, {
    format: 'video',
    files: [{ name: 'portada.png', width: 1080, height: 1920 }],
    video: { name: 'reel.mp4', width: 1080, height: 1920, duration: 21.6 },
    ...overrides,
  });
}

describe('video reels', () => {
  it('test_should_list_video_reel_with_its_duration', async () => {
    repo.listSlugs.mockResolvedValue(['pomodoro']);
    repo.findManifest.mockResolvedValue(videoReel('pomodoro'));

    const [post] = await service.listPosts();

    expect(post).toMatchObject({ format: 'video', slideCount: 1, videoDuration: 21.6 });
  });

  it('test_should_reject_video_format_without_mp4_and_mp4_on_other_formats', async () => {
    repo.listSlugs.mockResolvedValue(['sin-mp4', 'carrusel-con-mp4', 'mp4-mal-nombre']);
    repo.findManifest.mockImplementation(async (slug) => {
      if (slug === 'sin-mp4') return videoReel(slug, { video: undefined });
      if (slug === 'carrusel-con-mp4') return manifest(slug, { video: { name: 'reel.mp4', width: 1080, height: 1920, duration: 20 } });
      return videoReel(slug, { video: { name: '../reel.mp4', width: 1080, height: 1920, duration: 20 } });
    });

    expect(await service.listPosts()).toEqual([]);
  });

  it('test_should_return_a_signed_url_to_play_the_video', async () => {
    repo.findManifest.mockResolvedValue(videoReel('pomodoro'));
    const post = await service.getPost('pomodoro');
    expect(post.video).toEqual({ name: 'reel.mp4', width: 1080, height: 1920, duration: 21.6, url: 'https://signed/pomodoro/reel.mp4' });
  });

  it('test_should_serve_the_listed_mp4_and_nothing_else', async () => {
    repo.findManifest.mockResolvedValue(videoReel('pomodoro'));
    repo.getFile.mockResolvedValue({ body: 'stream' });

    await expect(service.getPostFile('pomodoro', 'reel.mp4')).resolves.toEqual({ body: 'stream', contentType: 'video/mp4' });
    await expect(service.getPostFile('pomodoro', 'otro.mp4')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('getPost', () => {
  it('test_should_return_caption_and_signed_url_per_file', async () => {
    repo.findManifest.mockResolvedValue(manifest('mi-post'));

    const post = await service.getPost('mi-post');

    expect(post.caption).toContain('calico-tutorias.com');
    expect(post.files).toEqual([
      { name: '01.png', width: 1080, height: 1350, url: 'https://signed/mi-post/01.png' },
      { name: '02.png', width: 1080, height: 1350, url: 'https://signed/mi-post/02.png' },
    ]);
  });

  it('test_should_return_script_and_cover_alt_apart_from_the_caption', async () => {
    repo.findManifest.mockResolvedValue(manifest('reel-pomodoro', {
      format: 'reel',
      files: [{ name: 'portada.png', width: 1080, height: 1920 }],
      script: '| Tiempo | Toma |\n| 0–3 s | Gancho |',
      coverAlt: '  Fondo naranja con el titular "Parcial sin pánico" y el gato de Calico  ',
    }));

    const post = await service.getPost('reel-pomodoro');

    expect(post.caption).toBe('Texto del post\ncalico-tutorias.com');
    expect(post.script).toBe('| Tiempo | Toma |\n| 0–3 s | Gancho |');
    expect(post.coverAlt).toBe('Fondo naranja con el titular "Parcial sin pánico" y el gato de Calico');
  });

  it('test_should_return_null_script_and_cover_alt_for_manifests_without_them', async () => {
    repo.findManifest.mockResolvedValue(manifest('mi-post'));

    const post = await service.getPost('mi-post');

    expect(post.script).toBeNull();
    expect(post.coverAlt).toBeNull();
  });

  it('test_should_skip_a_manifest_with_an_oversized_cover_alt', async () => {
    repo.listSlugs.mockResolvedValue(['largo']);
    repo.findManifest.mockResolvedValue(manifest('largo', { coverAlt: 'x'.repeat(1001) }));

    expect(await service.listPosts()).toEqual([]);
  });

  it('test_should_reject_path_traversal_slug', async () => {
    await expect(service.getPost('../news-images')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(repo.findManifest).not.toHaveBeenCalled();
  });

  it('test_should_throw_not_found_when_manifest_missing', async () => {
    repo.findManifest.mockResolvedValue(null);
    await expect(service.getPost('no-existe')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('getPostFile', () => {
  it('test_should_stream_a_file_listed_in_the_manifest', async () => {
    repo.findManifest.mockResolvedValue(manifest('mi-post'));
    repo.getFile.mockResolvedValue({ body: 'stream' });

    await expect(service.getPostFile('mi-post', '02.png')).resolves.toEqual({ body: 'stream', contentType: 'image/png' });
    expect(repo.getFile).toHaveBeenCalledWith('mi-post', '02.png');
  });

  it('test_should_not_serve_the_manifest_or_unlisted_files', async () => {
    repo.findManifest.mockResolvedValue(manifest('mi-post'));

    await expect(service.getPostFile('mi-post', 'manifest.json')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(service.getPostFile('mi-post', '09.png')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(repo.getFile).not.toHaveBeenCalled();
  });
});

describe('getPostDocument', () => {
  beforeEach(() => {
    repo.fileKey.mockImplementation((slug, name) => `marketing-posts/${slug}/${name}`);
  });

  it('test_should_return_title_key_and_real_size_of_the_pdf', async () => {
    repo.findManifest.mockResolvedValue(presentacion('repaso'));
    repo.headFile.mockResolvedValue({ contentLength: 1877426 });

    await expect(service.getPostDocument('repaso')).resolves.toEqual({
      title: 'Post repaso',
      key: 'marketing-posts/repaso/presentacion.pdf',
      size: 1877426,
    });
    expect(repo.headFile).toHaveBeenCalledWith('repaso', 'presentacion.pdf');
  });

  it('test_should_be_not_found_without_a_pdf_or_when_the_file_is_gone', async () => {
    repo.findManifest.mockResolvedValue(manifest('carrusel'));
    await expect(service.getPostDocument('carrusel')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    repo.findManifest.mockResolvedValue(null);
    await expect(service.getPostDocument('no-existe')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    repo.findManifest.mockResolvedValue(presentacion('repaso'));
    repo.headFile.mockRejectedValue(Object.assign(new Error('gone'), { code: 'NOT_FOUND' }));
    await expect(service.getPostDocument('repaso')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('test_should_reject_a_bad_slug_and_not_hide_an_s3_outage', async () => {
    await expect(service.getPostDocument('../secreto')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    repo.findManifest.mockResolvedValue(presentacion('repaso'));
    repo.headFile.mockRejectedValue(new Error('S3 down'));
    await expect(service.getPostDocument('repaso')).rejects.toThrow('S3 down');
  });
});

describe('deletePost', () => {
  it('test_should_remove_all_objects_and_return_title', async () => {
    repo.findManifest.mockResolvedValue(manifest('mi-post'));
    repo.removeAll.mockResolvedValue(3);

    await expect(service.deletePost('mi-post')).resolves.toEqual({ slug: 'mi-post', title: 'Post mi-post', removed: 3 });
    expect(repo.removeAll).toHaveBeenCalledWith('mi-post');
  });

  it('test_should_refuse_a_post_used_as_event_material_and_name_the_events', async () => {
    repo.findManifest.mockResolvedValue(manifest('mi-post'));
    materialRepo.findEventTitlesUsingPost.mockResolvedValue(['Repaso Nivel 3 IP', 'Repaso EDA']);

    await expect(service.deletePost('mi-post')).rejects.toMatchObject({
      code: 'POST_IN_USE',
      message: expect.stringContaining('Repaso Nivel 3 IP, Repaso EDA'),
    });
    expect(materialRepo.findEventTitlesUsingPost).toHaveBeenCalledWith('mi-post');
    expect(repo.removeAll).not.toHaveBeenCalled();
  });

  it('test_should_not_delete_if_the_usage_check_fails', async () => {
    repo.findManifest.mockResolvedValue(manifest('mi-post'));
    materialRepo.findEventTitlesUsingPost.mockRejectedValue(new Error('DB down'));

    await expect(service.deletePost('mi-post')).rejects.toThrow('DB down');
    expect(repo.removeAll).not.toHaveBeenCalled();
  });

  it('test_should_not_delete_when_post_does_not_exist', async () => {
    repo.findManifest.mockResolvedValue(null);
    await expect(service.deletePost('no-existe')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(repo.removeAll).not.toHaveBeenCalled();
  });
});

describe('agenda', () => {
  it('test_should_add_the_agenda_of_each_piece_to_the_list', async () => {
    repo.listSlugs.mockResolvedValue(['con-pieza', 'sin-pieza']);
    repo.findManifest.mockImplementation(async (slug) => manifest(slug));
    pieceRepo.listAgendaBySlugs.mockResolvedValue([{
      slug: 'con-pieza',
      createdAt: new Date('2026-10-10T15:00:00.000Z'),
      plannedFor: new Date('2026-10-20T00:00:00.000Z'),
      instagramPublishedAt: new Date('2026-10-21T00:00:00.000Z'),
      instagramPublishedBy: { name: 'Felipe', email: 'f@calico.co' },
    }]);

    const posts = await service.listPosts();
    expect(pieceRepo.listAgendaBySlugs).toHaveBeenCalledWith(['con-pieza', 'sin-pieza']);
    expect(posts.find((p) => p.slug === 'con-pieza')).toMatchObject({
      createdAt: new Date('2026-10-10T15:00:00.000Z'), plannedFor: '2026-10-20', instagramPublishedAt: '2026-10-21',
      instagramPublishedBy: 'Felipe', hasAgenda: true,
    });
    expect(posts.find((p) => p.slug === 'sin-pieza')).toMatchObject({
      createdAt: '2026-09-15T10:00:00.000Z', plannedFor: null, instagramPublishedAt: null, hasAgenda: false,
    });
  });

  it('test_should_still_list_posts_when_the_agenda_query_fails', async () => {
    repo.listSlugs.mockResolvedValue(['a']);
    repo.findManifest.mockResolvedValue(manifest('a'));
    pieceRepo.listAgendaBySlugs.mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const posts = await service.listPosts();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ slug: 'a', hasAgenda: false, plannedFor: null });
  });

  it('test_should_return_the_agenda_in_the_detail', async () => {
    repo.findManifest.mockResolvedValue(manifest('a'));
    pieceRepo.listAgendaBySlugs.mockResolvedValue([{ slug: 'a', createdAt: null, plannedFor: null, instagramPublishedAt: null, instagramPublishedBy: null }]);
    expect(await service.getPost('a')).toMatchObject({ hasAgenda: true, plannedFor: null, instagramPublishedAt: null });
  });
});
