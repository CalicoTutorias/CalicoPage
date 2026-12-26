/**
 * Horas en las que un tutor podría dar tutorías: lo que Calico le pregunta al
 * conectar Google Calendar cuando sus eventos significan «ocupado». Google dice
 * cuándo está ocupado, no cuándo quiere trabajar; sin este rango se publicarían
 * la madrugada y los fines de semana.
 *
 * Se guardan como bloques manuales semanales, que el tutor edita después en la
 * cuadrícula. Módulo puro: lo usan la ventana y el servidor.
 */

/** Orden en que se muestran los días (0 = domingo, como `dayOfWeek`). */
export const WEEK_DAYS = Object.freeze([1, 2, 3, 4, 5, 6, 0]);

export const DEFAULT_WORKING_HOURS = Object.freeze({
  days: Object.freeze([1, 2, 3, 4, 5]),
  startTime: '08:00',
  endTime: '20:00',
});

/** Horas para elegir: cada media hora, de 5:00 a 23:00. */
export const WORKING_HOUR_OPTIONS = Object.freeze(
  Array.from({ length: 37 }, (_, i) => {
    const minutes = 5 * 60 + i * 30;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }),
);

export const WORKING_HOURS_ERROR = Object.freeze({
  NO_DAYS: 'NO_DAYS',
  INVALID_RANGE: 'INVALID_RANGE',
});

/**
 * @param {{ days?: number[], startTime?: string, endTime?: string }|null|undefined} hours
 * @returns {string|null} valor de `WORKING_HOURS_ERROR`, o null si sirve
 */
export function workingHoursError(hours) {
  const days = hours?.days;
  if (!Array.isArray(days) || days.length === 0 || !days.every((d) => WEEK_DAYS.includes(d))) {
    return WORKING_HOURS_ERROR.NO_DAYS;
  }
  const start = WORKING_HOUR_OPTIONS.indexOf(hours.startTime);
  const end = WORKING_HOUR_OPTIONS.indexOf(hours.endTime);
  // Dos medias horas = 1 h, la tutoría más corta.
  if (start < 0 || end < 0 || end - start < 2) return WORKING_HOURS_ERROR.INVALID_RANGE;
  return null;
}
