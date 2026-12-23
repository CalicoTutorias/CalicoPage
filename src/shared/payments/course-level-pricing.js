/**
 * Precio recomendado por nivel de dificultad (`courses.complexity`), decisión
 * del equipo para 2027-1. De aquí sale el mínimo de los tutores en los repasos
 * (repaso-pricing.js).
 *
 * El precio de las tutorías NO depende del nivel: sale del precio de cada
 * materia y del rango alrededor de él (tutor-price.js, plan F3).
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

export function isCourseLevel(level) {
  return Object.prototype.hasOwnProperty.call(RECOMMENDED_PRICE_PER_HOUR, level);
}

/** @throws {PricingError} UNKNOWN_LEVEL si el nivel no existe. */
export function recommendedPriceForLevel(level) {
  if (!isCourseLevel(level)) {
    throw new PricingError(`Unknown course level: ${level}`, 'UNKNOWN_LEVEL');
  }
  return RECOMMENDED_PRICE_PER_HOUR[level];
}
