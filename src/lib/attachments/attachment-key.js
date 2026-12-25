/**
 * S3 keys of the files a student attaches to a session.
 *
 * Layout: session-attachments/{userId}/{subject-slug}/{YYYY-MM}/{batchId}/{file}
 *
 * The browser uploads the file and later sends the key back, so the key itself
 * says who asked for the upload URL. Without that, any key of the private bucket
 * (event materials, grades, payment proofs) could be attached to a session and
 * downloaded from there.
 */

const ROOT = 'session-attachments';
const KEY_TAIL = /^[a-z0-9-]+\/\d{4}-\d{2}\/[0-9a-f-]{36}\/[A-Za-z0-9_-]+(\.[a-z0-9]+)?$/;

export function buildAttachmentKey({ userId, subjectSlug, yearMonth, batchId, fileName }) {
  return `${ROOT}/${userId}/${subjectSlug}/${yearMonth}/${batchId}/${fileName}`;
}

/** Whether the key is in the attachments folder at all, whoever uploaded it. */
export function isAttachmentKey(s3Key) {
  return typeof s3Key === 'string' && s3Key.startsWith(`${ROOT}/`) && !s3Key.includes('..');
}

/** Whether `userId` is who asked for the URL this file was uploaded with. */
export function isOwnAttachmentKey(s3Key, userId) {
  const prefix = `${ROOT}/${userId}/`;
  return Boolean(userId) && isAttachmentKey(s3Key)
    && s3Key.startsWith(prefix) && KEY_TAIL.test(s3Key.slice(prefix.length));
}
