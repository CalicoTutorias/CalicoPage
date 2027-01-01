/**
 * Universities a person can choose as theirs. Client-safe (no server imports).
 *
 * Calico is not affiliated with any of them: the name is plain text, only to
 * order results. Never add logos, colours or anything that looks like an
 * endorsement, and never show someone's university to other people.
 *
 * `code` is what is stored in `users.university` and `users.verified_university`:
 * do not change one in use. With `domains`, an email of that university can be
 * verified; those also need `shortName` for the badge.
 */

const university = (code, name, extra = {}) => Object.freeze({ code, name, domains: Object.freeze([]), ...extra });

export const UNIVERSITIES = Object.freeze([
  university('uniandes', 'Universidad de los Andes', {
    shortName: 'Uniandes',
    domains: Object.freeze(['uniandes.edu.co']),
  }),
  university('javeriana', 'Pontificia Universidad Javeriana'),
  university('unicentral', 'Universidad Central'),
  university('unicartagena', 'Universidad de Cartagena'),
  university('udea', 'Universidad de Antioquia'),
  university('lasalle', 'Universidad de La Salle'),
  university('unisabana', 'Universidad de La Sabana'),
  university('udem', 'Universidad de Medellín'),
  university('urosario', 'Universidad del Rosario'),
  university('univalle', 'Universidad del Valle'),
  university('uninorte', 'Universidad del Norte'),
  university('udistrital', 'Universidad Distrital Francisco José de Caldas'),
  university('eafit', 'Universidad EAFIT'),
  university('ean', 'Universidad EAN'),
  university('eia', 'Universidad EIA'),
  university('unbosque', 'Universidad El Bosque'),
  university('uexternado', 'Universidad Externado de Colombia'),
  university('icesi', 'Universidad Icesi'),
  university('uis', 'Universidad Industrial de Santander'),
  university('utadeo', 'Universidad Jorge Tadeo Lozano'),
  university('unilibre', 'Universidad Libre'),
  university('unimilitar', 'Universidad Militar Nueva Granada'),
  university('unal', 'Universidad Nacional de Colombia'),
  university('upn', 'Universidad Pedagógica Nacional'),
  university('upb', 'Universidad Pontificia Bolivariana'),
  university('usta', 'Universidad Santo Tomás'),
].sort((a, b) => a.name.localeCompare(b.name, 'es')));

/** Chosen by who studies somewhere that is not in the list. */
export const OTHER_UNIVERSITY = 'other';

/** Every value `users.university` accepts, besides null (did not say). */
export const UNIVERSITY_CHOICES = Object.freeze([...UNIVERSITIES.map(({ code }) => code), OTHER_UNIVERSITY]);

/** Whether results can be ordered by it: 'other' says nothing about who shares it. */
export function isKnownUniversity(code) {
  return universityByCode(code) !== null;
}

/** Whether we can verify an email of that university today. */
export function canVerifyEmailOf(code) {
  return (universityByCode(code)?.domains.length ?? 0) > 0;
}

/**
 * In-app notification type that invites a user to verify their university
 * email. Here (client-safe) so the notification dropdown and the server share it.
 */
export const UNIVERSITY_VERIFICATION_TYPE = 'university_verification_reminder';

/** Lowercased, trimmed email; '' for anything that is not a string. */
export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/**
 * The university an email belongs to, by exact domain match (no subdomains,
 * so `x@alumni.uniandes.edu.co` does not count). null when none.
 */
export function universityForEmail(email) {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf('@');
  if (at <= 0 || at === normalized.length - 1) return null;
  const domain = normalized.slice(at + 1);
  return UNIVERSITIES.find((u) => u.domains.includes(domain)) ?? null;
}

/** University by its stored code; null for unknown or empty codes. */
export function universityByCode(code) {
  if (!code) return null;
  return UNIVERSITIES.find((u) => u.code === code) ?? null;
}
