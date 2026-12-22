/** What a student types when booking, shared by the Wompi checkout and the package booking. */

export const BOOKING_TOPICS_MAX = 2000;
const MAX_ATTACHMENTS = 5;

/** Metadata of files already uploaded to S3: only the known fields, 5 files at most. */
export function sanitizeBookingAttachments(attachments) {
  if (!Array.isArray(attachments)) return [];
  return attachments
    .filter((a) => a && typeof a.s3Key === 'string' && typeof a.fileName === 'string' && typeof a.mimeType === 'string')
    .slice(0, MAX_ATTACHMENTS)
    .map((a) => ({
      s3Key: a.s3Key,
      fileName: a.fileName,
      fileSize: Number(a.fileSize) || 0,
      mimeType: a.mimeType,
    }));
}
