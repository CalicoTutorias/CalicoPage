/**
 * Paquetes pagados por adelantado (plan F5-B) — matemática pura, segura en el
 * navegador: el estudiante ve las mismas cifras que escribe el servidor.
 *
 * El estudiante compra N horas con UN tutor en UNA materia, paga todo en un
 * solo cobro de Wompi y después agenda. Los niveles son los de package-math.js.
 *
 *   - El precio por hora queda fijo el día de la compra.
 *   - Cada tutoría toma del saldo lo que valen sus minutos y crea su propio
 *     pago (sin `wompi_id`): de ahí sale lo del tutor, que cobra por tutoría.
 *   - La tutoría que gasta los últimos minutos se lleva el saldo exacto: la suma
 *     de las tutorías es siempre lo que se pagó, sin pesos perdidos.
 *   - La comisión de Wompi se cobra UNA vez, sobre la compra; a cada tutoría le
 *     toca una parte según lo que vale.
 *   - Cancelar a tiempo (o que falle el tutor) devuelve las horas al saldo. Si
 *     el estudiante cancela en la última hora o no llega, la tutoría se da por
 *     usada: no hay devolución y el tutor la cobra completa.
 *   - Devolución: si no usó ninguna hora, el 100 % en los primeros 5 días
 *     hábiles (derecho de retracto, art. 47 de la Ley 1480 de 2011: sin
 *     descuentos, así Calico pierde lo de Wompi) y después el 95 %, como al
 *     cancelar una tutoría a tiempo. Si ya usó, nada. Si falla el tutor o
 *     Calico, el 100 % de lo que valen las horas sin usar.
 *   - Lo que se vence sin usar queda para Calico; el tutor no lo cobra.
 *
 * En estas funciones `payments` son los pagos de las tutorías del paquete:
 * `{ amount, session: { status, cancellationRule, startTimestamp, endTimestamp } }`.
 */

import { tutorPayoutAmount, wompiFee } from './fees';
import { MINUTES_PER_HOUR, isValidPackageHours, packagePricing, tierForHours } from './package-math';
import { CANCELLATION_RULES, cancellationSplit, paidFromPackage } from '../sessions/cancellation';
import { SESSION_DURATIONS, minutesBetween } from '../sessions/session-duration';
import { semesterOf, semesterRange } from '../tutors/follow-up';
import { businessDaysEnd } from '../utils/business-days';

/** Quién pide la devolución: el estudiante, o Calico porque el tutor no puede seguir. */
export const PREPAID_REFUND_CAUSES = Object.freeze({ STUDENT: 'student', PROVIDER: 'provider' });

/** Comprado con menos días que estos antes del fin del semestre, vence al final del siguiente. */
export const PREPAID_MIN_VALID_DAYS = 45;

/** Días hábiles después de la compra en que se devuelve todo (retracto). */
export const PREPAID_REGRET_BUSINESS_DAYS = 5;

const DAY_MS = 24 * 3_600_000;

/** Con cuántos días de anticipación se avisa que quedan horas por usar. */
export const PREPAID_REMIND_DAYS = 30;
/**
 * Un paquete vencido se cierra estos días después: la última tutoría puede ser
 * el último día y hay 48 h para reportar que alguien no llegó.
 */
export const PREPAID_CLOSE_GRACE_DAYS = 3;
const SHORTEST_SESSION = Math.min(...SESSION_DURATIONS);

export const isPrepaid = (pkg) => pkg?.paidAt != null;

/**
 * Si ya se pueden comprar paquetes en la página. Mientras no, la página los
 * muestra y el botón va a WhatsApp. Solo la simulación lo prende, hasta
 * que esté el panel del admin (plan F5-B, B7). Next escribe el valor al compilar.
 */
export const isPurchaseOpen = () => process.env.NEXT_PUBLIC_PREPAID_PACKAGES === 'true';

/**
 * La compra: lo que se cobra y el nivel que queda guardado en el paquete.
 * @param {{ pricePerHour: number, hours: number }} args
 * @returns {object|null} null si las horas o el precio no son válidos
 */
export function prepaidPurchase({ pricePerHour, hours }) {
  const perHour = Number(pricePerHour);
  if (!isValidPackageHours(hours) || !(perHour > 0)) return null;
  const { discountPercent, tutorSharePercent } = tierForHours(hours);
  const pricing = packagePricing({ originalAmount: perHour * Number(hours), discountPercent, tutorSharePercent });
  return {
    hours: Number(hours),
    committedMinutes: Number(hours) * MINUTES_PER_HOUR,
    pricePerHour: perHour,
    discountPercent,
    tutorSharePercent,
    originalAmount: pricing.originalAmount,
    discountAmount: pricing.discountAmount,
    amount: pricing.finalAmount,
  };
}

/** Hasta cuándo (sin incluirlo) sirven las horas compradas en `purchasedAt`. */
export function prepaidExpiresAt(purchasedAt = new Date()) {
  const { to } = semesterRange(semesterOf(purchasedAt));
  if (to.getTime() - purchasedAt.getTime() >= PREPAID_MIN_VALID_DAYS * DAY_MS) return to;
  return semesterRange(semesterOf(to)).to; // `to` ya es el primer día del siguiente
}

/**
 * Si una tutoría gasta horas del paquete: sí mientras esté en pie, y también si
 * el estudiante la canceló en la última hora. (Si no llegó, sigue `Completed`.)
 */
export function usesPackageHours(session) {
  if (session?.status === 'Rejected') return false;
  if (session?.status === 'Canceled') return session.cancellationRule === CANCELLATION_RULES.LATE;
  return Boolean(session);
}

/** Si falta saber en qué termina alguna tutoría del paquete: por dictar o con un «No llegó» sin decidir. */
export function hasOpenSessions(payments = []) {
  return payments.some(({ session }) => ['Pending', 'Accepted'].includes(session.status)
    || Boolean(session.noShows?.some((n) => n.status === 'Reported')));
}

/** Minutos y pesos usados y por usar. Incluye lo agendado que aún no se dicta. */
export function prepaidBalance({ committedMinutes, amount }, payments = []) {
  const counted = payments.filter((p) => usesPackageHours(p.session));
  const usedMinutes = counted.reduce((acc, p) => acc + minutesBetween(p.session.startTimestamp, p.session.endTimestamp), 0);
  const usedAmount = counted.reduce((acc, p) => acc + Number(p.amount), 0);
  return {
    usedMinutes,
    usedAmount,
    remainingMinutes: Math.max(0, Number(committedMinutes) - usedMinutes),
    remainingAmount: Math.max(0, Number(amount) - usedAmount),
  };
}

/**
 * Duraciones que se pueden agendar con los minutos que quedan. No ofrece una que
 * deje un resto más corto que cualquier tutoría (con 1 h 30 min, 1 h dejaría 30
 * min perdidos), a menos que el tutor no acepte otra.
 */
export function prepaidDurations(remainingMinutes, maxMinutes = Math.max(...SESSION_DURATIONS)) {
  const fit = SESSION_DURATIONS.filter((m) => m <= maxMinutes && m <= remainingMinutes);
  const clean = fit.filter((m) => m === remainingMinutes || remainingMinutes - m >= SHORTEST_SESSION);
  return clean.length > 0 ? clean : fit;
}

/**
 * El pago de UNA tutoría del paquete.
 * @param {object} pkg `{ committedMinutes, amount, pricePerHour, discountPercent, tutorSharePercent }`
 * @returns {object|null} los campos de dinero del pago, o null si no alcanza el saldo
 */
export function prepaidSessionPricing(pkg, payments, minutes) {
  const balance = prepaidBalance(pkg, payments);
  if (!(minutes > 0) || minutes > balance.remainingMinutes) return null;

  const list = packagePricing({
    originalAmount: (Number(pkg.pricePerHour) * minutes) / MINUTES_PER_HOUR,
    discountPercent: pkg.discountPercent,
    tutorSharePercent: pkg.tutorSharePercent,
  });
  const amount = minutes === balance.remainingMinutes
    ? balance.remainingAmount
    : Math.min(list.finalAmount, balance.remainingAmount);
  // El descuento que asume Calico no le cuesta al tutor.
  const tutorPayoutBase = amount + list.calicoDiscount;
  return {
    amount,
    originalAmount: list.originalAmount,
    discountAmount: Math.max(0, list.originalAmount - amount),
    tutorPayoutBase,
    tutorPayoutAmount: tutorPayoutAmount(tutorPayoutBase),
  };
}

/** Parte de la comisión de Wompi de la compra que le toca a `amount` pesos del paquete. */
export function prepaidWompiShare(amount, packageAmount) {
  const total = Number(packageAmount);
  if (!(total > 0)) return 0;
  return (wompiFee(total) * Number(amount)) / total;
}

/**
 * Comisión de Wompi de un pago cubierto por un paquete (`package: { paidAt, amount }`):
 * su parte de la de la compra. `undefined` en los demás: la suya propia (fees.js).
 */
export const packageWompiFee = (payment) => (
  paidFromPackage(payment) ? prepaidWompiShare(payment.amount, payment.package.amount) : undefined
);

/** Si la tutoría ya se dictó o se perdió: su plata ya cuenta en la ganancia. */
function isGiven(session, now) {
  if (!usesPackageHours(session)) return false;
  if (session.status !== 'Accepted') return session.status !== 'Pending';
  return new Date(session.endTimestamp) < now;
}

/**
 * Lo cobrado y sin dictar de un paquete abierto. `tutorAmount` es lo que se le
 * deberá al tutor por las horas que faltan por AGENDAR; lo de las ya agendadas
 * está guardado en sus pagos.
 */
export function prepaidNotGiven(pkg, payments = [], now = new Date()) {
  const given = prepaidBalance(pkg, payments.filter((p) => isGiven(p.session, now)));
  const { remainingMinutes } = prepaidBalance(pkg, payments);
  return {
    amount: given.remainingAmount,
    minutes: given.remainingMinutes,
    tutorAmount: prepaidSessionPricing(pkg, payments, remainingMinutes)?.tutorPayoutAmount ?? 0,
  };
}

/**
 * La plata de las horas sin usar de un paquete cerrado: `unused` se reparte
 * entre lo devuelto (o por devolver) y lo que queda para Calico, que paga la
 * parte de la comisión de Wompi. Una tutoría cancelada DESPUÉS del cierre no
 * cuenta aquí: su plata se devuelve por su propio pago (`refundStatus`).
 */
export function prepaidClosing({ amount, refundAmount }, payments = []) {
  const spent = payments
    .filter((p) => usesPackageHours(p.session) || p.refundStatus !== 'None')
    .reduce((acc, p) => acc + Number(p.amount), 0);
  const unused = Math.max(0, Number(amount) - spent);
  return { unused, kept: unused - Number(refundAmount ?? 0), wompiFee: prepaidWompiShare(unused, amount) };
}

/** Hasta cuándo (sin incluirlo) se devuelve todo lo de un paquete sin usar comprado en `paidAt`. */
export const prepaidRegretEndsAt = (paidAt) => businessDaysEnd(paidAt, PREPAID_REGRET_BUSINESS_DAYS);

/**
 * Pesos que se devuelven al cerrar el paquete en `now`. Las tutorías agendadas
 * cuentan como usadas: primero se cancelan.
 */
export function prepaidRefund(pkg, payments, cause, now = new Date()) {
  const { usedMinutes, remainingAmount } = prepaidBalance(pkg, payments);
  if (cause === PREPAID_REFUND_CAUSES.PROVIDER) return remainingAmount;
  if (usedMinutes > 0) return 0;
  if (isPrepaid(pkg) && now < prepaidRegretEndsAt(pkg.paidAt)) return remainingAmount;
  return cancellationSplit(CANCELLATION_RULES.EARLY, { amount: remainingAmount }).refund;
}
