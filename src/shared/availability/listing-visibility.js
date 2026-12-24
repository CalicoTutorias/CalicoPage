/**
 * Regla única de "¿este tutor aparece en las búsquedas de los estudiantes?".
 *
 * Un tutor aprobado y activo solo se lista si:
 *   - tiene foto de perfil (plan F9.3, desde 2026-12-22),
 *   - después de un reinicio de semestre (plan F9.8), ya vio los videos y leyó
 *     las reglas de los primeros pasos, y
 *   - tiene al menos `MIN_LISTING_HOURS` horas LIBRES en la ventana móvil de
 *     los próximos `AVAILABILITY_WINDOW_DAYS` días. "Libres" = bloques
 *     publicados menos sesiones ya reservadas, igual que calcula el semáforo
 *     del panel admin. Con menos de ese mínimo (o cero) no tiene sentido
 *     mostrarlo: no habría nada que reservarle.
 *
 * Como las horas libres dependen de la zona horaria del tutor y de restar
 * sesiones, no se pueden expresar en un `where` de Prisma. La regla se aplica
 * en dos pasos:
 *
 *   1. `listingCandidateWhere()` — pre-filtro barato EN LA BASE DE DATOS:
 *      aprobado + activo + con foto + al menos un bloque publicado
 *      reservable a futuro (semanal, o de fecha ≥ hoy; en modo «eventos =
 *      ocupado» solo cuentan los `calendar_sync`). Descarta de entrada a
 *      quien no tiene horario o foto.
 *   2. `deriveIsListed()` — veredicto final con la foto y las horas libres
 *      que calcula `tutor-availability-status.service.js` (campos `isListed`
 *      y `hiddenReasons`). Lo aplica `tutor-listing.service.js` sobre los
 *      candidatos del paso 1.
 *
 * El perfil directo del tutor no usa esta regla: es solo para las búsquedas.
 *
 * Módulo sin Prisma ni fetch: importable desde repositorios, servicios y
 * componentes de cliente.
 */

import {
  AVAILABILITY_SOURCE_CALENDAR_SYNC,
  CALENDAR_SYNC_MODE_BUSY,
  selectBookableBlocks,
} from '@/shared/availability/bookable-blocks';
import { DEFAULT_TIMEZONE } from '@/shared/config/availability';

/**
 * "Hoy" como `Date` a medianoche UTC del día civil en la zona de Calico. Es el
 * formato en que Prisma guarda un `@db.Date`, así que sirve para comparar con
 * `specific_date` sin desfases de zona horaria del servidor.
 *
 * @param {Date} [now]
 * @param {string} [timeZone]
 * @returns {Date}
 */
// Cache por zona horaria: construir el formatter es caro y esta función corre
// varias veces por request (listado de tutores, conteo por curso, semáforo).
const DAY_FORMATTERS = new Map();

function getDayFormatter(timeZone) {
  let formatter = DAY_FORMATTERS.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    DAY_FORMATTERS.set(timeZone, formatter);
  }
  return formatter;
}

export function startOfTodayAsDbDate(now = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const parts = getDayFormatter(timeZone)
    .formatToParts(now)
    .reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});

  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
}

/**
 * Fragmento `where` de Prisma sobre `Availability`: bloques que aún pueden
 * reservarse (semanales o de una fecha que no ha pasado).
 *
 * @param {Date} [today] — de `startOfTodayAsDbDate()`
 */
export function futureAvailabilityWhere(today = startOfTodayAsDbDate()) {
  return {
    OR: [
      { recurring: true },
      { specificDate: { gte: today } },
    ],
  };
}

/**
 * Fragmento `where` de Prisma sobre `User`: CANDIDATOS a aparecer (paso 1).
 * Aprobados, activos y con disponibilidad publicada a futuro. El veredicto
 * final lo da `deriveIsListed` con las horas libres. Nunca se usa en el panel
 * de administración, que debe ver a todos los tutores (precisamente para
 * poder avisar a los que no aparecen).
 *
 * @param {Date} [today]
 */
export function listingCandidateWhere(today = startOfTodayAsDbDate()) {
  const future = futureAvailabilityWhere(today);

  return {
    isTutorApproved: true,
    isActive: true,
    // Sin foto no aparece (F9.3). Un texto con solo espacios lo descarta el
    // paso 2 (`hasProfilePhoto`).
    NOT: [{ profilePictureUrl: null }, { profilePictureUrl: '' }],
    OR: [
      // Modo «eventos = disponible» (o sin schedule): cualquier bloque futuro.
      {
        schedule: null,
        availabilities: { some: future },
      },
      {
        schedule: { calendarSyncMode: null },
        availabilities: { some: future },
      },
      {
        schedule: { calendarSyncMode: { not: CALENDAR_SYNC_MODE_BUSY } },
        availabilities: { some: future },
      },
      // Modo «eventos = ocupado»: solo publican los bloques derivados de Google.
      {
        schedule: { calendarSyncMode: CALENDAR_SYNC_MODE_BUSY },
        availabilities: { some: { ...future, source: AVAILABILITY_SOURCE_CALENDAR_SYNC } },
      },
    ],
  };
}

/**
 * Paso 1 en JS: ¿hay algún bloque publicado entre los bloques futuros?
 *
 * @param {Array<{ source?: string|null }>} futureBlocks — ya filtrados con
 *   `futureAvailabilityWhere` (o equivalente)
 * @param {{ calendarSyncMode?: string|null }|null|undefined} schedule
 * @returns {boolean}
 */
export function hasBookableFutureBlocks(futureBlocks, schedule) {
  return selectBookableBlocks(futureBlocks ?? [], schedule).length > 0;
}

/** Motivos por los que un tutor no aparece, en el orden en que se muestran. */
export const LISTING_HIDDEN_REASON = Object.freeze({
  PHOTO: 'photo',
  AVAILABILITY: 'availability',
  ONBOARDING: 'onboarding',
});

/**
 * ¿Hay foto de perfil? Cualquier URL guardada cuenta (subida o de Google).
 *
 * @param {string|null|undefined} profilePictureUrl
 * @returns {boolean}
 */
export function hasProfilePhoto(profilePictureUrl) {
  return typeof profilePictureUrl === 'string' && profilePictureUrl.trim() !== '';
}

/**
 * Paso 2, función pura: por qué NO aparece en las búsquedas. Vacío = aparece.
 *
 * Se compara en MINUTOS enteros (como el semáforo) para evitar que un tutor
 * con exactamente el mínimo caiga del lado equivocado por redondeo. `hasPhoto`
 * debe ser `true` explícito: sin el dato, el tutor no se lista.
 *
 * @param {{ hasBookableBlocks: boolean, minutes: number, minListingMinutes: number, hasPhoto: boolean, onboardingPending?: boolean }} input
 * @returns {string[]} valores de `LISTING_HIDDEN_REASON`
 */
export function listingHiddenReasons({
  hasBookableBlocks, minutes, minListingMinutes, hasPhoto, onboardingPending = false,
}) {
  const reasons = [];
  if (onboardingPending) reasons.push(LISTING_HIDDEN_REASON.ONBOARDING);
  if (hasPhoto !== true) reasons.push(LISTING_HIDDEN_REASON.PHOTO);
  if (!hasBookableBlocks || !(minutes >= minListingMinutes)) {
    reasons.push(LISTING_HIDDEN_REASON.AVAILABILITY);
  }
  return reasons;
}

/**
 * Paso 2, función pura: ¿aparece en las búsquedas?
 *
 * @param {{ hasBookableBlocks: boolean, minutes: number, minListingMinutes: number, hasPhoto: boolean }} input
 * @returns {boolean}
 */
export function deriveIsListed(input) {
  return listingHiddenReasons(input).length === 0;
}

/**
 * ¿El semáforo dice que el tutor NO aparece? Centraliza la lectura del campo
 * para que la UI no repita `=== false` por todas partes.
 *
 * @param {{ isListed?: boolean }|null|undefined} availability
 * @returns {boolean}
 */
export function isHiddenFromStudents(availability) {
  return availability?.isListed === false;
}

/**
 * ¿No aparece porque le falta la foto? (puede faltarle también el horario).
 *
 * @param {{ isListed?: boolean, hiddenReasons?: string[] }|null|undefined} availability
 * @returns {boolean}
 */
export function isHiddenForMissingPhoto(availability) {
  return isHiddenFromStudents(availability)
    && Array.isArray(availability?.hiddenReasons)
    && availability.hiddenReasons.includes(LISTING_HIDDEN_REASON.PHOTO);
}

/**
 * ¿No aparece porque no ha terminado los primeros pasos del semestre?
 *
 * @param {{ isListed?: boolean, hiddenReasons?: string[] }|null|undefined} availability
 * @returns {boolean}
 */
export function isHiddenForOnboarding(availability) {
  return isHiddenFromStudents(availability)
    && Array.isArray(availability?.hiddenReasons)
    && availability.hiddenReasons.includes(LISTING_HIDDEN_REASON.ONBOARDING);
}

/**
 * ¿No aparece por el horario? Sin `hiddenReasons` (respuesta vieja) se asume
 * que sí, que era el único motivo antes de F9.3.
 *
 * @param {{ isListed?: boolean, hiddenReasons?: string[] }|null|undefined} availability
 * @returns {boolean}
 */
export function isHiddenForAvailability(availability) {
  if (!isHiddenFromStudents(availability)) return false;
  if (!Array.isArray(availability?.hiddenReasons)) return true;
  return availability.hiddenReasons.includes(LISTING_HIDDEN_REASON.AVAILABILITY);
}
