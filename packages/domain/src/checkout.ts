/** Rules of the cart and the checkout (architecture.md § 7.2), the same on the device and in the Worker. */

/** «Nike Dunk Low „Panda“»: a pair in one line, in the chat, the cart and the orders. */
export function pairTitle({
  brand,
  model,
  colorway,
}: {
  brand: string;
  model: string;
  colorway: string;
}): string {
  return `${brand} ${model} „${colorway}“`;
}

/** Pairs in one cart, and in one checkout (api.yaml `CheckoutInput.listingIds`). */
export const CART_MAX = 20;

/** Stripe takes at most 999 999,99 Kč in one payment; our amounts are whole crowns. */
export const PAYMENT_MAX_CZK = 999_999;

/** Whether a purchase fits into one payment, shipping included. */
export const isPayable = (totalCzk: number): boolean => totalCzk <= PAYMENT_MAX_CZK;

export type Totals = { itemsCzk: number; shippingCzk: number; totalCzk: number };
type Pair = { sellerId: string; priceCzk: number };
export type SellerGroup<P extends Pair> = Totals & { sellerId: string; pairs: P[] };

/**
 * One order for each seller, in the order of the cart, and shipping once for
 * each of them (D2-4). The totals of the groups add up to the totals of the
 * whole purchase.
 */
export function groupBySeller<P extends Pair>(
  pairs: readonly P[],
  shippingFeeCzk: number,
): Totals & { groups: SellerGroup<P>[] } {
  const bySeller = new Map<string, P[]>();
  for (const pair of pairs) {
    const group = bySeller.get(pair.sellerId);
    if (group) group.push(pair);
    else bySeller.set(pair.sellerId, [pair]);
  }
  const groups = [...bySeller].map(([sellerId, own]) => {
    const itemsCzk = own.reduce((sum, { priceCzk }) => sum + priceCzk, 0);
    return {
      sellerId,
      pairs: own,
      itemsCzk,
      shippingCzk: shippingFeeCzk,
      totalCzk: itemsCzk + shippingFeeCzk,
    };
  });
  const sum = (key: keyof Totals) => groups.reduce((total, group) => total + group[key], 0);
  return { groups, itemsCzk: sum('itemsCzk'), shippingCzk: sum('shippingCzk'), totalCzk: sum('totalCzk') };
}

/** How everybody calls an order. */
export function orderDisplayNumber(number: number | bigint): string {
  return `SC-${number}`;
}

/** The platform's share of an order in whole crowns, from the pairs only: shipping belongs to the seller (D2-4). */
export function platformFeeCzk(itemsCzk: number, feeBps: number): number {
  return Math.floor((itemsCzk * feeBps) / 10_000);
}
