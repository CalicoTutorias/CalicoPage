/**
 * Precio y reparto de un repaso (plan F6, decisión del equipo para 2027-1).
 * Puro y client-safe: lo usan el formulario del admin y event-earnings.js.
 *
 *   - Cada tutor recibe mínimo 1,5 × el precio recomendado del nivel × horas.
 *   - Calico, mínimo 30.000 por repaso.
 *   - Precio por estudiante = (mínimo de los tutores + el de Calico) / 11, más
 *     lo que cobra Wompi por cada pago.
 *   - Del inscrito 12 en adelante, lo que queda después de Wompi se reparte
 *     30 % para los tutores y 70 % para Calico.
 *   - Con menos de 11 inscritos el repaso se cancela: el sistema le avisa al
 *     admin y él decide (event-minimum.service.js).
 *
 * Ejemplo, 2 h de una materia intermedia: tutor 135.000 + Calico 30.000 =
 * 165.000 / 11 = 15.000 por estudiante → se cobran 16.350.
 *
 * Solo para repasos con `earningsRule: LEVEL_BASED` (los creados desde F6). El
 * mínimo por tutor queda guardado en el repaso (`events.tutor_min_payout`):
 * cambiar después el nivel de la materia no cambia lo que se acordó.
 */

import { eventSessionsOf, sessionHours, sessionsTotalHours } from '@/shared/events/event-sessions';
import { earlyBirdDiscount } from '@/shared/payments/event-pricing';
import { isCourseLevel, recommendedPriceForLevel } from '@/shared/payments/course-level-pricing';
import { IVA_RATE, WOMPI_FIXED_COP, WOMPI_PERCENT, wompiFee } from '@/shared/payments/fees';

/** Valor de `events.earnings_rule` de los repasos que siguen esta regla. */
export const LEVEL_BASED_RULE = 'LEVEL_BASED';

export const REPASO_POLICY = Object.freeze({
  tutorFactor:     1.5,            // sobre el precio recomendado del nivel, por hora
  calicoMin:       30_000,         // COP por repaso
  minStudents:     11,
  extraTutorShare: 0.30,           // de cada inscrito después del 11, tras Wompi
  defaultLevel:    'Foundational', // repaso sin materia
  priceStep:       50,             // el precio sugerido se redondea hacia arriba
});

/** Desde cuándo se avisa que faltan inscritos: horas antes de que empiece. */
export const REPASO_NOTICE_HOURS = 48;

/** Horas de clase: la suma de los días, la duración (hora por confirmar) o el rango. */
export function repasoHours(event) {
  const sessions = eventSessionsOf(event);
  if (sessions) return sessionsTotalHours(sessions);
  return sessionHours({ ...event, durationHours: event.timeTbc ? event.durationHours : null });
}

/** Mínimo por tutor (COP) según el nivel de la materia; null si aún no hay horas. */
export function repasoTutorMin({ level, hours }) {
  const h = Number(hours);
  if (!(h > 0)) return null;
  const recommended = recommendedPriceForLevel(isCourseLevel(level) ? level : REPASO_POLICY.defaultLevel);
  return Math.round(REPASO_POLICY.tutorFactor * recommended * h);
}

/**
 * Precio por estudiante con el que 11 inscritos cubren los dos mínimos, hacia
 * arriba al siguiente múltiplo de 50. null si falta el mínimo de los tutores.
 */
export function repasoSuggestedPrice({ tutorMin, tutorsCount = 1, viaWompi = true }) {
  const min = Number(tutorMin);
  if (!(min > 0)) return null;
  const { calicoMin, minStudents, priceStep } = REPASO_POLICY;
  const net = (min * Math.max(1, tutorsCount) + calicoMin) / minStudents;
  // Lo que hay que cobrar para que, después de wompiFee(precio), quede `net`.
  const price = viaWompi
    ? (net + WOMPI_FIXED_COP * (1 + IVA_RATE)) / (1 - WOMPI_PERCENT * (1 + IVA_RATE))
    : net;
  return Math.ceil(price / priceStep) * priceStep;
}

/**
 * Inscritos que necesita un repaso para hacerse; null si no tiene mínimo:
 * reglas viejas, gratis, o dictado por el equipo sin cobrar.
 */
export function repasoMinStudents({ earningsRule, price, tutorsUnpaid }) {
  if (earningsRule !== LEVEL_BASED_RULE || tutorsUnpaid || !(Number(price) > 0)) return null;
  return REPASO_POLICY.minStudents;
}

/**
 * Lo que se les debe a los tutores: su mínimo y el 30 % de lo que dejó cada
 * inscrito después del 11 (en orden de confirmación).
 *
 * `held`: el repaso ya pasó y nadie lo canceló, así que el admin decidió
 * hacerlo aunque faltaran inscritos. El tutor dio la clase: recibe su mínimo.
 */
export function repasoTutorPool({ amounts, viaWompi, tutorMin, tutorsCount, held = false }) {
  const { minStudents, extraTutorShare } = REPASO_POLICY;
  const meetsMinimum = amounts.length >= minStudents || (held && amounts.length > 0);
  if (!meetsMinimum) return { meetsMinimum: false, base: 0, extra: 0 };
  const extraNet = amounts
    .slice(minStudents)
    .reduce((acc, amount) => acc + amount - (viaWompi ? wompiFee(amount) : 0), 0);
  return {
    meetsMinimum: true,
    base:  Math.round(tutorMin * tutorsCount),
    extra: tutorsCount > 0 ? Math.max(0, Math.round(extraNet * extraTutorShare)) : 0,
  };
}

/**
 * Cómo queda el repaso con 11 inscritos al precio escrito en el formulario
 * (con su descuento para los primeros): lo de los tutores y lo de Calico.
 */
export function repasoForecast({
  price, earlyBirdSlots = 0, earlyBirdPercent = 0, tutorMin, tutorsCount = 1, viaWompi = true,
}) {
  const p = Number(price);
  if (!(p > 0) || !(Number(tutorMin) > 0)) return null;
  const { minStudents, calicoMin } = REPASO_POLICY;
  const discounted = Number(earlyBirdPercent) > 0 ? Math.min(minStudents, Math.max(0, Number(earlyBirdSlots) || 0)) : 0;
  const net = (amount) => amount - (viaWompi ? wompiFee(amount) : 0);
  const collected = discounted * net(p - earlyBirdDiscount(p, earlyBirdPercent)) + (minStudents - discounted) * net(p);
  const tutors = Math.round(Number(tutorMin) * Math.max(1, tutorsCount));
  const calico = Math.round(collected - tutors);
  return { students: minStudents, tutors, calico, belowCalicoMin: calico < calicoMin };
}
