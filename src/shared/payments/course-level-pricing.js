/**
 * Precio recomendado por nivel de dificultad — matemática pura (sin I/O),
 * única fuente de la regla (plan F2.1, decisión del equipo para 2027-1).
 *
 * Calico recomienda un precio por hora según el nivel de la materia
 * (`courses.complexity`), y cada tutor podrá fijar el suyo dentro de un rango
 * alrededor de ese precio (F3):
 *
 *   Nivel          Recomendado   Mínimo (−10 %)   Máximo (+25 %)
 *   Introductory      35.000         31.500           43.750
 *   Foundational      45.000         40.500           56.250
 *   Challenging       55.000         49.500           68.750
 *
 * Los bordes del rango están incluidos.
 *
 * Todavía NO cambia lo que se cobra: el cobro sigue saliendo de
 * `courses.base_price` (src/lib/payments/pricing.js) hasta F3.
 */

import { PricingError } from './session-amount.js';

/** Niveles en el orden en que se muestran (los valores de ComplexityEnum). */
export const COURSE_LEVELS = Object.freeze(['Introductory', 'Foundational', 'Challenging']);

/** Precio recomendado por hora (COP) de cada nivel. */
export const RECOMMENDED_PRICE_PER_HOUR = Object.freeze({
  Introductory: 35_000,
  Foundational: 45_000,
  Challenging: 55_000,
});

/** Cuánto puede bajar (−) y subir (+) un tutor desde el recomendado, en %. */
export const PRICE_RANGE_BELOW_PERCENT = 10;
export const PRICE_RANGE_ABOVE_PERCENT = 25;

export function isCourseLevel(level) {
  return Object.prototype.hasOwnProperty.call(RECOMMENDED_PRICE_PER_HOUR, level);
}

/**
 * Precio recomendado por hora y rango permitido de un nivel, en pesos enteros.
 *
 * @returns {{ level: string, recommended: number, min: number, max: number }}
 * @throws {PricingError} UNKNOWN_LEVEL si el nivel no existe.
 */
export function priceRangeForLevel(level) {
  if (!isCourseLevel(level)) {
    throw new PricingError(`Unknown course level: ${level}`, 'UNKNOWN_LEVEL');
  }
  const recommended = RECOMMENDED_PRICE_PER_HOUR[level];
  return {
    level,
    recommended,
    min: Math.round((recommended * (100 - PRICE_RANGE_BELOW_PERCENT)) / 100),
    max: Math.round((recommended * (100 + PRICE_RANGE_ABOVE_PERCENT)) / 100),
  };
}

/**
 * ¿Ese precio por hora cabe en el rango del nivel? Bordes incluidos; un
 * precio que no es un número finito nunca cabe.
 *
 * @throws {PricingError} UNKNOWN_LEVEL si el nivel no existe.
 */
export function isPriceInLevelRange(pricePerHour, level) {
  const { min, max } = priceRangeForLevel(level);
  const price = Number(pricePerHour);
  return Number.isFinite(price) && price >= min && price <= max;
}
