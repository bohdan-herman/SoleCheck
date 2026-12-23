import type { CheckoutQuote, UnavailableReason } from '@solecheck/contracts';
import type { CartItem } from '../../state/cart';

export type CartRow = CartItem & {
  /** The price differs from the one the buyer has seen. */
  isPriceChanged: boolean;
};

export type CartView = {
  groups: { seller: CartItem['seller']; rows: CartRow[] }[];
  unavailable: { item: CartItem; reason: UnavailableReason }[];
};

/**
 * The cart with what the server says about it. The answer may still be about
 * the cart before the last change: it holds for the pairs it knows, while a
 * total is only ever shown from an answer about exactly these pairs.
 */
export function cartView(items: readonly CartItem[], quote: CheckoutQuote | undefined): CartView {
  const reasons = new Map(quote?.unavailable.map(({ listingId, reason }) => [listingId, reason]));
  const prices = quotedPrices(quote);
  const groups = new Map<string, CartView['groups'][number]>();
  const unavailable: CartView['unavailable'] = [];
  for (const item of items) {
    const reason = reasons.get(item.listingId);
    if (reason !== undefined) {
      unavailable.push({ item, reason });
      continue;
    }
    const priceCzk = prices.get(item.listingId) ?? item.priceCzk;
    const row = { ...item, priceCzk, isPriceChanged: priceCzk !== item.priceCzk };
    const group = groups.get(item.seller.id);
    if (group) group.rows.push(row);
    else groups.set(item.seller.id, { seller: item.seller, rows: [row] });
  }
  return { groups: [...groups.values()], unavailable };
}

/** Prices by listing, for the rows and for `acceptPrices`. */
export function quotedPrices(quote: CheckoutQuote | undefined): Map<string, number> {
  const listings = quote?.groups.flatMap((group) => group.listings) ?? [];
  return new Map(listings.flatMap(({ id, priceCzk }) => (priceCzk === null ? [] : [[id, priceCzk]])));
}
