/**
 * Precio por hora de cada tutor en cada materia (plan F3) — puro y client-safe,
 * única fuente de la regla.
 *
 * El precio recomendado es el de la materia (`courses.base_price`) y es el que
 * cobran todos por defecto. Cada tutor puede poner el suyo
 * (`tutor_courses.price_per_hour`, null = el recomendado) entre −10 % y +25 %
 * del recomendado, bordes incluidos. No depende del nivel de la materia.
 *
 *   Recomendado   Mínimo   Máximo
 *      35.000     31.500   43.750
 *      45.000     40.500   56.250
 *      55.000     49.500   68.750
 */

/** Cuánto puede bajar (−) y subir (+) un tutor desde el recomendado, en %. */
export const TUTOR_PRICE_BELOW_PERCENT = 10;
export const TUTOR_PRICE_ABOVE_PERCENT = 25;

/**
 * Rango permitido alrededor del precio recomendado, en pesos enteros.
 * @returns {{ recommended: number, min: number, max: number } | null} null si la materia no tiene precio.
 */
export function tutorPriceRange(basePrice) {
  const recommended = Number(basePrice);
  if (!Number.isFinite(recommended) || recommended <= 0) return null;
  return {
    recommended,
    min: Math.round((recommended * (100 - TUTOR_PRICE_BELOW_PERCENT)) / 100),
    max: Math.round((recommended * (100 + TUTOR_PRICE_ABOVE_PERCENT)) / 100),
  };
}

/** ¿Puede el tutor poner este precio? Pesos enteros, dentro del rango. */
export function isTutorPriceAllowed(price, basePrice) {
  const range = tutorPriceRange(basePrice);
  return range !== null && Number.isInteger(price) && price >= range.min && price <= range.max;
}

/**
 * Lo que cobra el tutor por hora en la materia. Si Calico cambió el precio
 * recomendado y el del tutor quedó por fuera del rango nuevo, cuenta el borde
 * más cercano; lo que guardó no se toca.
 * @param {{ basePrice: unknown, tutorPrice?: unknown }} args  acepta Decimals de Prisma y texto
 * @returns {number|null} null si la materia no tiene precio.
 */
export function tutorPricePerHour({ basePrice, tutorPrice = null }) {
  const range = tutorPriceRange(basePrice);
  if (!range) return null;
  const own = Number(tutorPrice);
  if (!Number.isFinite(own) || own <= 0) return range.recommended;
  return Math.min(Math.max(own, range.min), range.max);
}

/** El precio de todos, o null si no cobran lo mismo (o falta alguno). */
export function commonPrice(prices) {
  const [first] = prices;
  return Number(first) > 0 && prices.every((price) => price === first) ? first : null;
}
