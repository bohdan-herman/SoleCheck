import { describe, expect, it } from 'vitest';
import { czkToStripeAmount, formatCzk, formatCzkChange, stripeAmountToCzk } from './money.ts';

const NBSP = ' ';

describe('Stripe amounts', () => {
  it('converts crowns to hellers and back', () => {
    expect(czkToStripeAmount(5890)).toBe(589_000);
    expect(stripeAmountToCzk(589_000)).toBe(5890);
    expect(czkToStripeAmount(0)).toBe(0);
  });

  it('round-trips every whole amount of the price range (100–500 000 Kč + shipping)', () => {
    for (const czk of [100, 200, 15_399, 500_000, 500_100, 2_000_000]) {
      expect(stripeAmountToCzk(czkToStripeAmount(czk))).toBe(czk);
    }
  });

  it('rejects fractions, negatives and unsafe numbers', () => {
    expect(() => czkToStripeAmount(10.5)).toThrow(RangeError);
    expect(() => czkToStripeAmount(-1)).toThrow(RangeError);
    expect(() => czkToStripeAmount(Number.NaN)).toThrow(RangeError);
    expect(() => czkToStripeAmount(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    expect(() => stripeAmountToCzk(12_345)).toThrow(RangeError);
    expect(() => stripeAmountToCzk(-100)).toThrow(RangeError);
  });
});

describe('formatCzk', () => {
  it('groups thousands with non-breaking spaces: «5 890 Kč»', () => {
    expect(formatCzk(5890)).toBe(`5${NBSP}890${NBSP}Kč`);
    expect(formatCzk(1500)).toBe(`1${NBSP}500${NBSP}Kč`);
    expect(formatCzk(500_000)).toBe(`500${NBSP}000${NBSP}Kč`);
    expect(formatCzk(1_234_567)).toBe(`1${NBSP}234${NBSP}567${NBSP}Kč`);
  });

  it('keeps small amounts ungrouped', () => {
    expect(formatCzk(0)).toBe(`0${NBSP}Kč`);
    expect(formatCzk(100)).toBe(`100${NBSP}Kč`);
    expect(formatCzk(999)).toBe(`999${NBSP}Kč`);
  });

  it('writes negatives with a real minus sign', () => {
    expect(formatCzk(-2000)).toBe(`−2${NBSP}000${NBSP}Kč`);
  });

  it('rejects fractions', () => {
    expect(() => formatCzk(1.5)).toThrow(RangeError);
  });
});

describe('formatCzkChange', () => {
  it('signs balance changes', () => {
    expect(formatCzkChange(5990)).toBe(`+5${NBSP}990${NBSP}Kč`);
    expect(formatCzkChange(-2000)).toBe(`−2${NBSP}000${NBSP}Kč`);
    expect(formatCzkChange(0)).toBe(`0${NBSP}Kč`);
  });
});
