import {
  COURSE_LEVELS,
  RECOMMENDED_PRICE_PER_HOUR,
  isCourseLevel,
  isPriceInLevelRange,
  priceRangeForLevel,
} from '@/shared/payments/course-level-pricing';
import { PricingError } from '@/shared/payments/session-amount';

describe('priceRangeForLevel', () => {
  // La tabla de la decisión del equipo (pendiente-decisiones-equipo.txt, punto 2).
  it.each([
    ['Introductory', 35_000, 31_500, 43_750],
    ['Foundational', 45_000, 40_500, 56_250],
    ['Challenging', 55_000, 49_500, 68_750],
  ])('%s: recomendado %d, rango %d–%d', (level, recommended, min, max) => {
    expect(priceRangeForLevel(level)).toEqual({ level, recommended, min, max });
  });

  it.each([undefined, null, '', 'introductory', 'Easy', 'toString', '__proto__'])(
    'rechaza el nivel %p',
    (level) => {
      expect(() => priceRangeForLevel(level)).toThrow(PricingError);
      try { priceRangeForLevel(level); } catch (e) { expect(e.code).toBe('UNKNOWN_LEVEL'); }
    },
  );

  it('cubre exactamente los valores de ComplexityEnum', () => {
    expect([...COURSE_LEVELS]).toEqual(['Introductory', 'Foundational', 'Challenging']);
    expect(Object.keys(RECOMMENDED_PRICE_PER_HOUR).sort()).toEqual([...COURSE_LEVELS].sort());
    expect(COURSE_LEVELS.every(isCourseLevel)).toBe(true);
  });
});

describe('isPriceInLevelRange', () => {
  it.each([
    // bordes incluidos
    ['Introductory', 31_500, true], ['Introductory', 43_750, true],
    ['Foundational', 40_500, true], ['Foundational', 56_250, true],
    ['Challenging', 49_500, true], ['Challenging', 68_750, true],
    // justo afuera
    ['Introductory', 31_499, false], ['Introductory', 43_751, false],
    ['Foundational', 40_499, false], ['Foundational', 56_251, false],
    ['Challenging', 49_499, false], ['Challenging', 68_751, false],
    // los precios de hoy que no son recomendados de ningún nivel
    ['Introductory', 40_000, true], ['Foundational', 40_000, false],
    ['Foundational', 50_000, true], ['Challenging', 50_000, true],
    // texto numérico (Decimal de Prisma serializado)
    ['Foundational', '45000.00', true],
  ])('%s a %p -> %p', (level, price, expected) => {
    expect(isPriceInLevelRange(price, level)).toBe(expected);
  });

  it.each([null, undefined, '', 'abc', NaN, Infinity])('un precio %p nunca cabe', (price) => {
    expect(isPriceInLevelRange(price, 'Foundational')).toBe(false);
  });

  it('nivel desconocido -> PricingError', () => {
    expect(() => isPriceInLevelRange(45_000, 'Medium')).toThrow(PricingError);
  });
});
