/** Hours as the student reads them: 90 minutes → "1,5" (es) / "1.5" (en). */
export function formatPackageHours(minutes, locale) {
  return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-CO', { maximumFractionDigits: 1 }).format(minutes / 60);
}

/** Expiry days are Bogotá days, whatever the time zone of the browser. */
export const PACKAGE_DAY = Object.freeze({ day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' });

/** Codes with their own text in `packages.errors`; the rest read "generic". */
const KNOWN_ERRORS = new Set([
  'RATE_LIMITED', 'SELF_BOOKING', 'TUTOR_NOT_APPROVED', 'COURSE_NOT_OFFERED', 'PACKAGE_TUTOR_DECLINED', 'PRICE_CHANGED',
  'PACKAGE_CLOSED', 'PACKAGE_EXPIRED', 'PACKAGE_HOURS_EXCEEDED', 'PACKAGE_DURATION_NOT_ALLOWED', 'PACKAGE_STARTED',
  'ATTACHMENT_INVALID',
]);
export const packageErrorKey = (code) => `packages.errors.${KNOWN_ERRORS.has(code) ? code : 'generic'}`;
