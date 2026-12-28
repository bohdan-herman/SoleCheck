import { describe, expect, it } from 'vitest';
import { groupBySeller, isPayable, PAYMENT_MAX_CZK, platformFeeCzk } from './checkout.ts';
import { czkToStripeAmount } from './money.ts';

const pair = (sellerId: string, priceCzk: number) => ({ sellerId, priceCzk });

describe('groupBySeller', () => {
  it('counts shipping once for every seller, however many pairs they have', () => {
    const cart = [pair('tom', 5_890), pair('eva', 1_250), pair('tom', 1_200)];
    expect(groupBySeller(cart, 100)).toEqual({
      groups: [
        { sellerId: 'tom', pairs: [cart[0], cart[2]], itemsCzk: 7_090, shippingCzk: 100, totalCzk: 7_190 },
        { sellerId: 'eva', pairs: [cart[1]], itemsCzk: 1_250, shippingCzk: 100, totalCzk: 1_350 },
      ],
      itemsCzk: 8_340,
      shippingCzk: 200,
      totalCzk: 8_540,
    });
  });

  it('is all zeros for nothing', () => {
    expect(groupBySeller([], 100)).toEqual({ groups: [], itemsCzk: 0, shippingCzk: 0, totalCzk: 0 });
  });
});

describe('isPayable', () => {
  it('is what Stripe takes in one payment: at most 999 999,99 Kč, so 999 999 whole crowns', () => {
    expect(czkToStripeAmount(PAYMENT_MAX_CZK)).toBeLessThanOrEqual(99_999_999);
    expect(czkToStripeAmount(PAYMENT_MAX_CZK + 1)).toBeGreaterThan(99_999_999);
    expect(isPayable(PAYMENT_MAX_CZK)).toBe(true);
    expect(isPayable(PAYMENT_MAX_CZK + 1)).toBe(false);
  });
});

describe('platformFeeCzk', () => {
  it.each([
    [5_890, 0, 0],
    [5_890, 500, 294],
    [199, 50, 0],
    [500_000, 10_000, 500_000],
  ])('takes %i Kč at %i bps as %i Kč', (items, bps, fee) => {
    expect(platformFeeCzk(items, bps)).toBe(fee);
  });
});
