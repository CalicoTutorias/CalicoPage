/**
 * Configuración centralizada de los umbrales de disponibilidad de tutores.
 *
 * Se usa en el panel de administración para clasificar a cada tutor activo
 * según cuántas horas libres tiene en la ventana móvil de los próximos días.
 * No son secretos: tienen valor por defecto y la app arranca sin ellos.
 *
 * Uso:
 *   import { MIN_HOURS_THRESHOLD } from '@/shared/config/availability';
 */

/**
 * Lee una variable de entorno numérica y positiva.
 * Si falta, no es un número o es <= 0, cae al valor por defecto (con un aviso
 * en desarrollo) en vez de propagar un NaN que rompería las comparaciones.
 *
 * @param {string} key
 * @param {number} fallback
 * @returns {number}
 */
export function readPositiveNumber(key, fallback) {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;

  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[shared/config/availability] ${key}="${raw}" no es un número positivo; usando ${fallback}.`);
    }
    return fallback;
  }

  return value;
}

/** Tamaño de la ventana móvil, en días, contada desde NOW(). */
export const AVAILABILITY_WINDOW_DAYS = readPositiveNumber('AVAILABILITY_WINDOW_DAYS', 7);

/**
 * Horas libres mínimas dentro de la ventana para que un tutor se considere
 * con buena disponibilidad (verde). Por debajo es amarillo; cero es rojo.
 */
export const MIN_HOURS_THRESHOLD = readPositiveNumber('MIN_HOURS_THRESHOLD', 10);

/**
 * Días tras los cuales una sincronización se considera rancia. Un calendario
 * sincronizado hace un mes describe bloques que ya no reflejan la realidad, así
 * que el tutor vuelve a contarse como "no conectado" (gris).
 */
export const CALENDAR_SYNC_STALE_DAYS = readPositiveNumber('CALENDAR_SYNC_STALE_DAYS', 14);

/**
 * Horas libres mínimas en la ventana para que un tutor APAREZCA en las
 * búsquedas de los estudiantes. Por debajo (o con cero) se oculta: no habría
 * nada que reservarle. Es independiente del semáforo (`MIN_HOURS_THRESHOLD`
 * es el "recomendado"; este es el "mínimo para existir").
 */
export const MIN_LISTING_HOURS = readPositiveNumber('MIN_LISTING_HOURS', 3);

/** Zona horaria por defecto cuando el tutor no tiene `Schedule`. */
export const DEFAULT_TIMEZONE = 'America/Bogota';

/**
 * Anticipación mínima, en minutos, con la que un estudiante ve un horario para
 * agendarlo (6 h). La aplican el calendario de un tutor
 * (AvailabilityService._filterSixHourRule) y la disponibilidad conjunta de una
 * materia (course-availability.service). El cobro todavía no la exige (plan F7.3).
 */
export const STUDENT_BOOKING_NOTICE_MINUTES = 6 * 60;

/**
 * Anticipación mínima de un tutor, en minutos. Hoy es la misma para todos:
 * `Schedule.minBookingNotice` existe (24 h por defecto), pero ninguna pantalla
 * lo muestra ni la reserva lo aplica, y usarlo solo aquí escondería tutores que
 * el estudiante sí puede agendar. Si pasa a regir, este es el lugar.
 * @param {object|null} [_schedule]
 */
export const bookingNoticeMinutesOf = (_schedule) => STUDENT_BOOKING_NOTICE_MINUTES;

/**
 * Días que el envío MASIVO del recordatorio "pon tu horario" espera antes de
 * volver a escribir al mismo tutor. El envío individual desde el detalle del
 * tutor no respeta este margen: el admin lo pide a propósito.
 */
export const AVAILABILITY_REMINDER_COOLDOWN_DAYS = readPositiveNumber('AVAILABILITY_REMINDER_COOLDOWN_DAYS', 3);

/**
 * Días que el aviso "pide esta materia" (admin → Personas → Reclutamiento)
 * espera antes de volver a escribirle al mismo tutor por la MISMA materia
 * (plan F9.2). Por otra materia sí le puede llegar antes, máximo un aviso al día.
 */
export const COURSE_RECRUIT_COOLDOWN_DAYS = readPositiveNumber('COURSE_RECRUIT_COOLDOWN_DAYS', 7);
