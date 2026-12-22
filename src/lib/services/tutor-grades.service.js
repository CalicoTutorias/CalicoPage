/**
 * The university grades of a tutor application (plan F9.5): a private file the
 * applicant uploads straight to S3 and only an admin opens. Rules and key:
 * src/shared/tutors/interview.js.
 */

import { randomBytes } from 'crypto';
import * as s3 from '../s3';
import * as tutorApplicationRepository from '../repositories/tutor-application.repository';
import { GRADES_TYPES, gradesFileError, gradesFolder, isGradesKey } from '@/shared/tutors/interview';

const UPLOAD_URL_EXPIRY = 10 * 60;
const VIEW_URL_EXPIRY = 5 * 60;

export function applicationError(code, extra = {}) {
  return Object.assign(new Error(code), { code, ...extra });
}

/** Presigned PUT. The browser sends `contentType` and `x-amz-tagging: status=unconfirmed`. */
export async function generateGradesUploadUrl(userId, { mimeType, fileSize }) {
  const invalid = gradesFileError({ mimeType, fileSize });
  if (invalid) throw applicationError(invalid);
  const s3Key = `${gradesFolder(userId)}${randomBytes(12).toString('hex')}.${GRADES_TYPES[mimeType]}`;
  const uploadUrl = await s3.generateUploadUrl(s3Key, mimeType, {
    expiresIn: UPLOAD_URL_EXPIRY,
    contentLength: fileSize,
    tagging: 'status=unconfirmed',
  });
  return { uploadUrl, s3Key, contentType: mimeType };
}

/**
 * Check the file the applicant says they uploaded and keep it (the lifecycle
 * rule deletes what stays `unconfirmed`).
 * @returns {Promise<string>} the key
 */
export async function confirmGrades(userId, s3Key) {
  if (!isGradesKey(s3Key, userId)) throw applicationError('GRADES_REQUIRED');
  let head;
  try {
    head = await s3.headObject(s3Key);
  } catch (err) {
    if (err.code === 'NOT_FOUND') throw applicationError('GRADES_REQUIRED');
    throw err;
  }
  const invalid = gradesFileError({ mimeType: head.contentType, fileSize: head.contentLength });
  if (invalid) throw applicationError(invalid);
  try {
    await s3.setObjectTags(s3Key, { status: 'confirmed' });
  } catch (err) {
    console.error(`[tutor-grades] Failed to confirm the tag of ${s3Key}: ${err.message}`);
  }
  return s3Key;
}

/** Short-lived URL for an admin, or null when the last application has no grades. */
export async function getGradesUrl(userId) {
  const application = await tutorApplicationRepository.findLatestByUserId(userId);
  return application?.gradesS3Key ? s3.generateDownloadUrl(application.gradesS3Key, VIEW_URL_EXPIRY) : null;
}
