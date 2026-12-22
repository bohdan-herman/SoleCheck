import { describe, expect, it } from 'vitest';
import { EU_SIZES, euSizesFor, fromEu, sizesOfSystem, toEu, type SizeGender } from './index.ts';

const BRANDS = [
  'Nike',
  'Jordan',
  'Adidas',
  'New Balance',
  'Asics',
  'Puma',
  'Converse',
  'Vans',
  'Salomon',
  'Hoka',
  'Reebok',
  'Unknown Brand',
];
const GENDERS: SizeGender[] = ['men', 'women', 'unisex', 'kids'];

/** Every brand × gender × EU size: the domain is small enough to check all of it, not a random sample. */
const CASES = BRANDS.flatMap((brand) => GENDERS.map((gender) => ({ brand, gender })));

describe('brand charts (plan.md M2.1)', () => {
  it.each([
    // brand, gender, US, UK, EU — lines read from each brand's own chart
    ['Nike', 'men', 9.5, 8.5, 43],
    ['Nike', 'women', 8, 5.5, 39],
    ['Nike', 'kids', 5, 4.5, 37.5],
    ['Jordan', 'men', 10, 9, 44],
    ['Adidas', 'unisex', 9, 8.5, 42.5], // 42 ⅔ on the label
    ['Adidas', 'women', 7.5, 6, 39.5], // 39 ⅓
    ['New Balance', 'men', 9, 8.5, 42.5],
    ['New Balance', 'men', 14, 13.5, 49],
    ['New Balance', 'women', 8, 6, 39],
    ['Asics', 'men', 9, 8, 42.5],
    ['Asics', 'women', 8, 6, 39.5],
    ['Asics', 'kids', 4, 3, 36],
    ['Puma', 'men', 9, 8, 42],
    ['Puma', 'women', 7.5, 5, 38],
    ['Converse', 'unisex', 7, 7, 40],
    ['Converse', 'women', 9, 7, 40],
    ['Vans', 'unisex', 9, 8, 42],
    ['Vans', 'women', 8, 5.5, 38.5],
    ['Salomon', 'unisex', 9, 8.5, 42.5], // 42 ⅔
    ['Salomon', 'women', 16, 14.5, 50.5], // 50 ⅔
    ['Hoka', 'men', 10, 9.5, 44],
    ['Hoka', 'women', 8, 6.5, 40],
    ['Reebok', 'men', 9, 8, 42],
    ['Reebok', 'women', 8.5, 6, 39],
  ] as const)('%s %s: US %d = UK %d = EU %d', (brand, gender, us, uk, eu) => {
    expect(toEu(brand, 'US', us, gender)).toBe(eu);
    expect(toEu(brand, 'UK', uk, gender)).toBe(eu);
    expect(fromEu(brand, 'US', eu, gender)).toBe(us);
    expect(fromEu(brand, 'UK', eu, gender)).toBe(uk);
  });

  it.each(CASES)('$brand $gender: US rises with EU, and each line converts both ways', (c) => {
    const labels = EU_SIZES.map((eu) => fromEu(c.brand, 'US', eu, c.gender)).filter((us) => us !== null);
    expect(labels.length).toBeGreaterThan(10);
    expect([...labels].sort((a, b) => a - b)).toEqual(labels);
    for (const us of sizesOfSystem(c.brand, 'US', c.gender)) {
      const eu = toEu(c.brand, 'US', us, c.gender);
      expect(EU_SIZES).toContain(eu);
      expect(fromEu(c.brand, 'US', eu ?? 0, c.gender)).toBe(us);
    }
  });
});

describe('conversion properties, over the whole domain', () => {
  it.each(CASES)('$brand $gender: EU → US → EU comes back within one step', ({ brand, gender }) => {
    for (const eu of EU_SIZES) {
      const us = fromEu(brand, 'US', eu, gender);
      if (us === null) continue;
      const back = toEu(brand, 'US', us, gender);
      expect(Math.abs((back ?? 0) - eu), `EU ${eu} → US ${us} → EU ${String(back)}`).toBeLessThanOrEqual(0.5);
    }
  });

  it.each(CASES)('$brand $gender: euSizesFor is the exact inverse of fromEu', ({ brand, gender }) => {
    for (const system of ['US', 'UK'] as const) {
      const found = sizesOfSystem(brand, system, gender).flatMap((size) => [
        ...euSizesFor(brand, system, size, gender),
      ]);
      expect(found).toEqual(EU_SIZES.filter((eu) => fromEu(brand, system, eu, gender) !== null));
    }
  });
});

describe('edges', () => {
  it('uses the general chart for an unknown brand and ignores case and spaces', () => {
    expect(toEu('Mizuno', 'US', 9.5, 'men')).toBe(43);
    expect(fromEu(' NEW BALANCE ', 'UK', 42.5, 'men')).toBe(8.5);
  });

  it('takes the smaller size halfway between two lines of the chart', () => {
    // Nike has no EU 41.5: US 8 is 41, US 8.5 is 42.
    expect(fromEu('Nike', 'US', 41.5, 'men')).toBe(8);
    expect(euSizesFor('Nike', 'US', 8, 'men')).toEqual([41, 41.5]);
  });

  it('finds both pairs that share one UK size', () => {
    expect(euSizesFor('Nike', 'UK', 6, 'men')).toEqual([39, 39.5, 40]);
  });

  it('answers null outside the chart instead of guessing', () => {
    expect(fromEu('Nike', 'US', 20, 'kids')).toBeNull();
    expect(fromEu('Reebok', 'US', 36, 'men')).toBeNull();
    expect(toEu('Nike', 'US', 30, 'men')).toBeNull();
    expect(euSizesFor('Nike', 'US', 30, 'men')).toEqual([]);
  });

  it('rounds EU itself to the nearest half and keeps it in 16–52', () => {
    expect(toEu('Adidas', 'EU', 42.67, 'men')).toBe(42.5);
    expect(toEu('Adidas', 'EU', 43.33, 'men')).toBe(43.5);
    expect(toEu('Nike', 'EU', 53, 'men')).toBeNull();
    expect(fromEu('Nike', 'EU', 43, 'men')).toBe(43);
  });
});
