import {
  COURSE_LEVELS, RECOMMENDED_PRICE_PER_HOUR, isCourseLevel, recommendedPriceForLevel,
} from '@/shared/payments/course-level-pricing';
import { PricingError } from '@/shared/payments/session-amount';

describe('recommendedPriceForLevel', () => {
  // La tabla de la decisión del equipo (pendiente-decisiones-equipo.txt, punto 2).
  it.each([['Introductory', 35_000], ['Foundational', 45_000], ['Challenging', 55_000]])(
    '%s: %d', (level, price) => expect(recommendedPriceForLevel(level)).toBe(price),
  );

  it.each([undefined, null, '', 'introductory', 'Easy', 'toString', '__proto__'])('rechaza el nivel %p', (level) => {
    expect(() => recommendedPriceForLevel(level)).toThrow(PricingError);
    expect(() => recommendedPriceForLevel(level)).toThrow(expect.objectContaining({ code: 'UNKNOWN_LEVEL' }));
  });

  it('cubre exactamente los valores de ComplexityEnum', () => {
    expect([...COURSE_LEVELS]).toEqual(['Introductory', 'Foundational', 'Challenging']);
    expect(Object.keys(RECOMMENDED_PRICE_PER_HOUR).sort()).toEqual([...COURSE_LEVELS].sort());
    expect(COURSE_LEVELS.every(isCourseLevel)).toBe(true);
  });
});
