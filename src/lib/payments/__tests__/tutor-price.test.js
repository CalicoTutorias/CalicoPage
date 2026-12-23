import {
  commonPrice, isTutorPriceAllowed, tutorPricePerHour, tutorPriceRange,
} from '@/shared/payments/tutor-price';
import { parseCopPrice } from '@/shared/payments/cop-input';

describe('tutorPriceRange', () => {
  it.each([
    [35_000, 31_500, 43_750], [40_000, 36_000, 50_000], [45_000, 40_500, 56_250],
    [50_000, 45_000, 62_500], [55_000, 49_500, 68_750],
  ])('recomendado %i: entre %i y %i', (recommended, min, max) => {
    expect(tutorPriceRange(recommended)).toEqual({ recommended, min, max });
    expect(tutorPriceRange(`${recommended}.00`)).toEqual({ recommended, min, max }); // Decimal serializado
  });

  it.each([null, undefined, 0, -1, 'abc', NaN])('sin precio (%p) no hay rango', (price) => {
    expect(tutorPriceRange(price)).toBeNull();
  });
});

describe('isTutorPriceAllowed', () => {
  it.each([
    [40_500, true], [56_250, true], [45_000, true],
    [40_499, false], [56_251, false], [45_000.5, false], ['45000', false], [NaN, false], [null, false],
  ])('%p con recomendado 45.000 -> %p', (price, expected) => {
    expect(isTutorPriceAllowed(price, 45_000)).toBe(expected);
  });
  it('sin precio recomendado no se puede poner ninguno', () => {
    expect(isTutorPriceAllowed(45_000, null)).toBe(false);
  });
});

describe('tutorPricePerHour', () => {
  it('sin precio propio cobra el recomendado', () => {
    expect(tutorPricePerHour({ basePrice: '45000.00' })).toBe(45_000);
    expect(tutorPricePerHour({ basePrice: 45_000, tutorPrice: null })).toBe(45_000);
  });
  it('con precio propio cobra el suyo', () => {
    expect(tutorPricePerHour({ basePrice: 45_000, tutorPrice: '50000.00' })).toBe(50_000);
  });
  it('si Calico cambia el recomendado y el suyo queda por fuera, cobra el borde', () => {
    expect(tutorPricePerHour({ basePrice: 60_000, tutorPrice: 50_000 })).toBe(54_000);
    expect(tutorPricePerHour({ basePrice: 35_000, tutorPrice: 50_000 })).toBe(43_750);
  });
  it('materia sin precio: null', () => {
    expect(tutorPricePerHour({ basePrice: null, tutorPrice: 50_000 })).toBeNull();
  });
});

it('commonPrice: el precio solo si es el mismo para todos', () => {
  expect(commonPrice([45_000, 45_000])).toBe(45_000);
  expect(commonPrice([45_000, 50_000])).toBeNull();
  expect(commonPrice([45_000, null])).toBeNull();
  expect(commonPrice([])).toBeNull();
});

it.each([['40.000', 40_000], ['40,000', 40_000], [' 40000 ', 40_000], ['', NaN], ['-1', NaN], ['40k', NaN]])(
  'parseCopPrice(%p) -> %p', (text, value) => expect(parseCopPrice(text)).toBe(value),
);
