/** Business codes the API answers with: each one has its own translated message. */
const KNOWN_ERRORS = new Set([
  'INVALID_STUDENT_PHONE',
  'INVALID_WHATSAPP_TAG',
  'STUDENT_CONTACT_REQUIRED',
  'TUTOR_NOT_APPROVED',
  'COURSE_NOT_OFFERED',
  'COURSE_NOT_FOUND',
  'NO_PRICE',
  'SELF_BOOKING',
  'SLOT_NOT_AVAILABLE',
  'SLOT_IN_PAST',
  'SESSION_CONFLICT',
  'STUDENT_CONTACT_CONFLICT',
  'PAYMENT_NOT_FOUND',
  'PAYMENT_IS_NOT_MANUAL',
  'PAYMENT_ALREADY_PAID',
  'SESSION_NOT_PAYABLE',
  'PROOF_INVALID_TYPE',
  'PROOF_TOO_LARGE',
  'PROOF_KEY_INVALID',
  'PROOF_NOT_UPLOADED',
  'PROOF_NOT_FOUND',
  'UPLOAD_FAILED',
  'COUPON_INVALID',
  'COUPON_NOT_STARTED',
  'COUPON_EXPIRED',
  'COUPON_EXHAUSTED',
  'COUPON_USER_LIMIT',
  'COUPON_FIRST_SESSION_ONLY',
  'COUPON_NOT_APPLICABLE',
  'PACKAGE_WITH_COUPON',
  'PACKAGE_INVALID_HOURS',
  'PACKAGE_MISMATCH',
  'PACKAGE_NOT_FOUND',
  'PACKAGE_CLOSED',
  'PACKAGE_TUTOR_DECLINED',
  'PACKAGE_HOURS_EXCEEDED',
]);

/**
 * i18n key for a failed AdminService call: requireAdminUser rate-limits each
 * admin (30 req/min) with a 429, known codes have their own message and
 * anything else gets `fallbackKey`.
 */
export function errorKey(res, fallbackKey) {
  if (res?.status === 429) return 'admin.manualSessions.errors.RATE_LIMITED';
  return KNOWN_ERRORS.has(res?.error) ? `admin.manualSessions.errors.${res.error}` : fallbackKey;
}
