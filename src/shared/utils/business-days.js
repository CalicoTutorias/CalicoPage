/**
 * Días hábiles en Colombia: de lunes a viernes, sin festivos, en hora de Bogotá
 * (UTC−5 todo el año). Puro, sirve en el navegador y en el servidor.
 */

const DAY_MS = 24 * 3_600_000;
const BOGOTA_OFFSET_MS = 5 * 3_600_000;
const MONDAY = 1;

/** Festivos de fecha fija, [mes, día]. */
const FIXED = [[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]];
/** Los que pasan al lunes siguiente (Ley Emiliani). El 9 de julio, Virgen de Chiquinquirá, es el más nuevo. */
const MOVED = [[1, 6], [3, 19], [6, 29], [7, 9], [8, 15], [10, 12], [11, 1], [11, 11]];
/** Días desde el domingo de Pascua: Jueves y Viernes Santo, Ascensión, Corpus Christi y Sagrado Corazón. */
const FROM_EASTER = [-3, -2, 43, 64, 71];

/** Los días se cuentan como medianoches UTC: `Date.UTC(año, mes, día)`. */
const weekday = (day) => new Date(day).getUTCDay();
const nextMonday = (day) => day + ((MONDAY - weekday(day) + 7) % 7) * DAY_MS;

/** Domingo de Pascua (algoritmo gregoriano de Meeus). */
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

/** Festivos de un año, en orden, como "YYYY-MM-DD". */
export function colombianHolidays(year) {
  const sunday = easter(year);
  const days = [
    ...FIXED.map(([m, d]) => Date.UTC(year, m - 1, d)),
    ...MOVED.map(([m, d]) => nextMonday(Date.UTC(year, m - 1, d))),
    ...FROM_EASTER.map((n) => sunday + n * DAY_MS),
  ];
  return [...new Set(days)].sort((a, b) => a - b).map((day) => new Date(day).toISOString().slice(0, 10));
}

function isBusinessDay(day) {
  if ([0, 6].includes(weekday(day))) return false;
  const date = new Date(day);
  return !colombianHolidays(date.getUTCFullYear()).includes(date.toISOString().slice(0, 10));
}

/**
 * Cuándo se acaban `count` días hábiles contados desde el día siguiente a
 * `from`: la medianoche de Bogotá en que termina el último (sin incluirla).
 */
export function businessDaysEnd(from, count) {
  let day = Math.floor((new Date(from).getTime() - BOGOTA_OFFSET_MS) / DAY_MS) * DAY_MS;
  for (let left = count; left > 0;) {
    day += DAY_MS;
    if (isBusinessDay(day)) left -= 1;
  }
  return new Date(day + DAY_MS + BOGOTA_OFFSET_MS);
}
