/**
 * Unit tests for session-attachment.service.js
 *
 * All external dependencies (S3, Prisma, repositories) are mocked.
 * Zero real network or database calls.
 */

// ─── Mocks ───────────────────────────────────────────────────────────────────

jest.mock('../../s3', () => ({
  buildS3Client: jest.fn(),
  generateUploadUrl: jest.fn().mockResolvedValue('https://s3.amazonaws.com/presigned-put-url'),
  generateDownloadUrl: jest.fn().mockResolvedValue('https://s3.amazonaws.com/presigned-get-url'),
  deleteObject: jest.fn().mockResolvedValue(undefined),
  // The service builds its own S3 client (for PutObjectTagging) via this factory.
  buildS3Client: jest.fn(() => ({ send: jest.fn().mockResolvedValue({}) })),
}));

jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn().mockImplementation(() => ({
    send: jest.fn().mockResolvedValue({}),
  })),
  PutObjectTaggingCommand: jest.fn(),
}));

jest.mock('../../repositories/session-attachment.repository', () => ({
  createMany: jest.fn().mockResolvedValue([
    { id: 'att-1', sessionId: 'session-1', s3Key: 'key-1', fileName: 'file.pdf', fileSize: 1024, mimeType: 'application/pdf' },
  ]),
  findBySessionId: jest.fn().mockResolvedValue([]),
  deleteBySessionId: jest.fn().mockResolvedValue({ count: 0 }),
}));

jest.mock('../../repositories/session.repository', () => ({
  findById: jest.fn().mockResolvedValue(null),
  isStudentInSession: jest.fn().mockResolvedValue(false),
}));

// ─── Imports (after mocks) ───────────────────────────────────────────────────

import {
  generateUploadUrls,
  generateSessionUploadUrls,
  registerAttachments,
  registerSessionAttachments,
  getAuthorizedDownloadUrls,
  cleanupOrphanedFiles,
  deleteSessionAttachments,
} from '../session-attachment.service';

import { generateUploadUrl, generateDownloadUrl, deleteObject } from '../../s3';
import * as attachmentRepo from '../../repositories/session-attachment.repository';
import * as sessionRepo from '../../repositories/session.repository';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const VALID_FILES = [
  { fileName: 'notes.pdf', mimeType: 'application/pdf', fileSize: 5000 },
  { fileName: 'diagram.png', mimeType: 'image/png', fileSize: 2000 },
];

const VALID_OPTS = { subject: 'Cálculo Diferencial', userId: 'student-1' };

function mockSession({ tutorId = 10, status = 'Pending', participants = [] } = {}) {
  return {
    id: 'session-1',
    tutorId,
    status,
    participants,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('session-attachment.service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // generateSessionUploadUrls (session-scoped wrapper)
  // ═══════════════════════════════════════════════════════════════════════════

  describe('generateSessionUploadUrls', () => {
    it('derives the subject from the session course (Session has no subject column)', async () => {
      sessionRepo.findById.mockResolvedValue({
        id: 'session-1',
        course: { name: 'Álgebra Lineal', code: 'ALG101' },
      });
      sessionRepo.isStudentInSession.mockResolvedValue(true);

      const result = await generateSessionUploadUrls('session-1', 'student-1', VALID_FILES);

      // Key path uses the course-name slug, proving the subject was derived.
      expect(result.urls[0].s3Key).toMatch(/^session-attachments\/student-1\/algebra-lineal\//);
      expect(generateUploadUrl).toHaveBeenCalledTimes(2);
    });

    it('falls back to the course code, then a default, when the name is missing', async () => {
      sessionRepo.findById.mockResolvedValue({ id: 'session-1', course: { code: 'ALG101' } });
      sessionRepo.isStudentInSession.mockResolvedValue(true);

      const result = await generateSessionUploadUrls('session-1', 'student-1', VALID_FILES);
      expect(result.urls[0].s3Key).toMatch(/^session-attachments\/student-1\/alg101\//);
    });

    it('rejects with FORBIDDEN when the requester is not the session student', async () => {
      sessionRepo.findById.mockResolvedValue({ id: 'session-1', course: { name: 'X' } });
      sessionRepo.isStudentInSession.mockResolvedValue(false);

      await expect(
        generateSessionUploadUrls('session-1', 'intruder', VALID_FILES),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(generateUploadUrl).not.toHaveBeenCalled();
    });

    it('rejects with NOT_FOUND when the session does not exist', async () => {
      sessionRepo.findById.mockResolvedValue(null);
      sessionRepo.isStudentInSession.mockResolvedValue(false);

      await expect(
        generateSessionUploadUrls('ghost', 'student-1', VALID_FILES),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // generateUploadUrls
  // ═══════════════════════════════════════════════════════════════════════════

  describe('generateUploadUrls', () => {
    it('returns batchId and presigned URLs for valid files', async () => {
      const result = await generateUploadUrls(VALID_FILES, VALID_OPTS);

      expect(result.batchId).toBeDefined();
      expect(typeof result.batchId).toBe('string');
      expect(result.batchId.length).toBeGreaterThan(0);

      expect(result.urls).toHaveLength(2);
      expect(result.urls[0]).toMatchObject({
        s3Key: expect.stringContaining('session-attachments/'),
        uploadUrl: 'https://s3.amazonaws.com/presigned-put-url',
        fileName: 'notes.pdf',
      });
      expect(result.urls[1].fileName).toBe('diagram.png');

      // Verify S3 was called with contentLength and tagging options
      expect(generateUploadUrl).toHaveBeenCalledTimes(2);
      expect(generateUploadUrl).toHaveBeenCalledWith(
        expect.stringContaining('session-attachments/'),
        'application/pdf',
        { contentLength: 5000, tagging: 'status=unconfirmed' },
      );
    });

    it('builds key with subject-slug / YYYY-MM / batchId / sanitized-name structure under the uploader', async () => {
      const result = await generateUploadUrls(
        [{ fileName: 'Taller 1.pdf', mimeType: 'application/pdf', fileSize: 100 }],
        VALID_OPTS,
      );

      const s3Key = result.urls[0].s3Key;
      const yearMonth = (() => {
        const d = new Date();
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      })();

      // Pattern: session-attachments/student-1/calculo-diferencial/YYYY-MM/{uuid}/Taller_1-XXXXXX.pdf
      const pattern = new RegExp(
        `^session-attachments/student-1/calculo-diferencial/${yearMonth}/[0-9a-f-]{36}/Taller_1-[a-f0-9]{6}\\.pdf$`,
      );
      expect(s3Key).toMatch(pattern);
      expect(s3Key.split('/')[4]).toBe(result.batchId);
    });

    it('sanitizes filenames in S3 keys (path traversal)', async () => {
      const files = [{ fileName: '../../../etc/passwd.pdf', mimeType: 'application/pdf', fileSize: 100 }];
      const result = await generateUploadUrls(files, VALID_OPTS);

      const s3Key = result.urls[0].s3Key;
      expect(s3Key).not.toContain('..');
      expect(s3Key).not.toContain('/etc/');
      expect(s3Key).toContain('session-attachments/');
    });

    it('appends a random suffix so duplicate filenames within a batch do not collide', async () => {
      const files = [
        { fileName: 'image.jpg', mimeType: 'image/jpeg', fileSize: 100 },
        { fileName: 'image.jpg', mimeType: 'image/jpeg', fileSize: 200 },
      ];
      const result = await generateUploadUrls(files, VALID_OPTS);

      expect(result.urls[0].s3Key).not.toBe(result.urls[1].s3Key);
      // Both keys should still end with .jpg and start with "image-"
      expect(result.urls[0].s3Key).toMatch(/\/image-[a-f0-9]{6}\.jpg$/);
      expect(result.urls[1].s3Key).toMatch(/\/image-[a-f0-9]{6}\.jpg$/);
    });

    it('rejects empty file array', async () => {
      await expect(generateUploadUrls([], VALID_OPTS)).rejects.toThrow('al menos un archivo');
    });

    it('rejects more than 5 files', async () => {
      const tooMany = Array(6).fill(VALID_FILES[0]);
      await expect(generateUploadUrls(tooMany, VALID_OPTS)).rejects.toThrow('Máximo 5');
    });

    it('rejects missing subject', async () => {
      await expect(generateUploadUrls(VALID_FILES, { userId: 'student-1' })).rejects.toThrow('materia');
      await expect(generateUploadUrls(VALID_FILES, { subject: '   ', userId: 'student-1' })).rejects.toThrow('materia');
    });

    it('rejects disallowed MIME type', async () => {
      const bad = [{ fileName: 'hack.exe', mimeType: 'application/x-msdownload', fileSize: 100 }];
      await expect(generateUploadUrls(bad, VALID_OPTS)).rejects.toThrow('no permitido');
    });

    it('rejects file exceeding 10 MB', async () => {
      const big = [{ fileName: 'big.pdf', mimeType: 'application/pdf', fileSize: 11 * 1024 * 1024 }];
      await expect(generateUploadUrls(big, VALID_OPTS)).rejects.toThrow('10 MB');
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // registerAttachments
  // ═══════════════════════════════════════════════════════════════════════════

  describe('registerAttachments', () => {
    it('creates DB records and triggers S3 tag confirmation', async () => {
      const meta = [{ s3Key: 'session-attachments/student-1/algebra/2026-12/b/key-1.pdf', fileName: 'file.pdf', fileSize: 1024, mimeType: 'application/pdf' }];

      const result = await registerAttachments('session-1', meta);

      expect(attachmentRepo.createMany).toHaveBeenCalledWith('session-1', meta);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('att-1');
    });

    it('refuses a file from another folder of the bucket', async () => {
      const meta = [{ s3Key: 'event-materials/x/guia.pdf', fileName: 'guia.pdf', fileSize: 1, mimeType: 'application/pdf' }];
      await expect(registerAttachments('session-1', meta)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(attachmentRepo.createMany).not.toHaveBeenCalled();
    });

    it('returns empty array when no attachments provided', async () => {
      const result = await registerAttachments('session-1', []);
      expect(result).toEqual([]);
      expect(attachmentRepo.createMany).not.toHaveBeenCalled();
    });
  });

  describe('registerSessionAttachments', () => {
    const register = async (userId, s3Key) => registerSessionAttachments('session-1', userId, [
      { s3Key, fileName: 'a.pdf', fileSize: 1, mimeType: 'application/pdf' },
    ]);

    it('registers a file the same student uploaded, and refuses it to anyone else', async () => {
      sessionRepo.isStudentInSession.mockResolvedValue(true);
      const { urls: [{ s3Key }] } = await generateUploadUrls(VALID_FILES, VALID_OPTS);

      await expect(register('student-1', s3Key)).resolves.toHaveLength(1);
      await expect(register('student-2', s3Key)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // getAuthorizedDownloadUrls — ACCESS CONTROL MATRIX
  // ═══════════════════════════════════════════════════════════════════════════

  describe('getAuthorizedDownloadUrls', () => {
    const STUDENT_ID = 1;
    const TUTOR_ID = 10;
    const OTHER_USER_ID = 99;

    const attachmentRecords = [
      { id: 'att-1', s3Key: 'key-1', fileName: 'notes.pdf', fileSize: 5000, mimeType: 'application/pdf', uploadedAt: new Date() },
    ];

    beforeEach(() => {
      attachmentRepo.findBySessionId.mockResolvedValue(attachmentRecords);
    });

    it('ALLOWS student creator — always', async () => {
      sessionRepo.findById.mockResolvedValue(
        mockSession({ tutorId: TUTOR_ID, status: 'Accepted', participants: [{ studentId: STUDENT_ID }] }),
      );

      const result = await getAuthorizedDownloadUrls('session-1', STUDENT_ID);

      expect(result.authorized).toBe(true);
      expect(result.attachments).toHaveLength(1);
      expect(result.attachments[0].downloadUrl).toBe('https://s3.amazonaws.com/presigned-get-url');
      expect(generateDownloadUrl).toHaveBeenCalledWith('key-1', 900); // 15 min expiry
    });

    it('ALLOWS assigned tutor on Pending session', async () => {
      sessionRepo.findById.mockResolvedValue(
        mockSession({ tutorId: TUTOR_ID, status: 'Pending', participants: [{ studentId: STUDENT_ID }] }),
      );

      const result = await getAuthorizedDownloadUrls('session-1', TUTOR_ID);

      expect(result.authorized).toBe(true);
      expect(result.attachments).toHaveLength(1);
    });

    it('ALLOWS assigned tutor on Accepted session', async () => {
      sessionRepo.findById.mockResolvedValue(
        mockSession({ tutorId: TUTOR_ID, status: 'Accepted', participants: [{ studentId: STUDENT_ID }] }),
      );

      const result = await getAuthorizedDownloadUrls('session-1', TUTOR_ID);

      expect(result.authorized).toBe(true);
    });

    it('DENIES assigned tutor on Rejected session', async () => {
      sessionRepo.findById.mockResolvedValue(
        mockSession({ tutorId: TUTOR_ID, status: 'Rejected', participants: [{ studentId: STUDENT_ID }] }),
      );

      const result = await getAuthorizedDownloadUrls('session-1', TUTOR_ID);

      expect(result.authorized).toBe(false);
      expect(result.reason).toBeDefined();
      expect(result.attachments).toBeUndefined();
    });

    it('DENIES assigned tutor on Canceled session', async () => {
      sessionRepo.findById.mockResolvedValue(
        mockSession({ tutorId: TUTOR_ID, status: 'Canceled', participants: [{ studentId: STUDENT_ID }] }),
      );

      const result = await getAuthorizedDownloadUrls('session-1', TUTOR_ID);

      expect(result.authorized).toBe(false);
      expect(result.reason).toContain('cancelada');
    });

    it('DENIES a different tutor (not assigned)', async () => {
      sessionRepo.findById.mockResolvedValue(
        mockSession({ tutorId: TUTOR_ID, status: 'Pending', participants: [{ studentId: STUDENT_ID }] }),
      );

      const result = await getAuthorizedDownloadUrls('session-1', OTHER_USER_ID);

      expect(result.authorized).toBe(false);
    });

    it('throws NOT_FOUND for non-existent session', async () => {
      sessionRepo.findById.mockResolvedValue(null);

      await expect(getAuthorizedDownloadUrls('nonexistent', STUDENT_ID)).rejects.toThrow('no encontrada');
    });

    it('returns empty array when session has no attachments', async () => {
      sessionRepo.findById.mockResolvedValue(
        mockSession({ tutorId: TUTOR_ID, status: 'Pending', participants: [{ studentId: STUDENT_ID }] }),
      );
      attachmentRepo.findBySessionId.mockResolvedValue([]);

      const result = await getAuthorizedDownloadUrls('session-1', TUTOR_ID);

      expect(result.authorized).toBe(true);
      expect(result.attachments).toEqual([]);
      expect(generateDownloadUrl).not.toHaveBeenCalled();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // cleanupOrphanedFiles — Resilience
  // ═══════════════════════════════════════════════════════════════════════════

  describe('cleanupOrphanedFiles', () => {
    it('deletes all S3 objects', async () => {
      await cleanupOrphanedFiles(['key-1', 'key-2']);

      expect(deleteObject).toHaveBeenCalledTimes(2);
      expect(deleteObject).toHaveBeenCalledWith('key-1');
      expect(deleteObject).toHaveBeenCalledWith('key-2');
    });

    it('does NOT throw when some deletions fail (Promise.allSettled)', async () => {
      deleteObject
        .mockResolvedValueOnce(undefined) // key-1 succeeds
        .mockRejectedValueOnce(new Error('S3 network error')); // key-2 fails

      // Must NOT throw — fire-and-forget resilience
      await expect(cleanupOrphanedFiles(['key-1', 'key-2'])).resolves.toBeUndefined();
    });

    it('handles empty array gracefully', async () => {
      await cleanupOrphanedFiles([]);
      expect(deleteObject).not.toHaveBeenCalled();
    });

    it('handles null/undefined gracefully', async () => {
      await cleanupOrphanedFiles(null);
      expect(deleteObject).not.toHaveBeenCalled();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // deleteSessionAttachments
  // ═══════════════════════════════════════════════════════════════════════════

  describe('deleteSessionAttachments', () => {
    it('deletes DB records then cleans S3', async () => {
      attachmentRepo.findBySessionId.mockResolvedValue([
        { id: 'att-1', s3Key: 'key-1' },
        { id: 'att-2', s3Key: 'key-2' },
      ]);

      await deleteSessionAttachments('session-1');

      expect(attachmentRepo.deleteBySessionId).toHaveBeenCalledWith('session-1');
      expect(deleteObject).toHaveBeenCalledTimes(2);
    });

    it('skips S3 cleanup when no attachments exist', async () => {
      attachmentRepo.findBySessionId.mockResolvedValue([]);

      await deleteSessionAttachments('session-1');

      expect(attachmentRepo.deleteBySessionId).toHaveBeenCalledWith('session-1');
      expect(deleteObject).not.toHaveBeenCalled();
    });
  });
});
