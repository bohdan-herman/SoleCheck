import {
  ListingStatus,
  PaymentIntentStatus,
  type CheckoutQuote,
  type UnavailableReason,
} from '@solecheck/contracts';
import { groupBySeller, type SellerGroup, type Totals } from '@solecheck/domain';
import { z } from 'zod';
import { CARD_COLUMNS, CardRow, toCard } from '../catalog/cards.ts';
import { getPublicProfiles } from '../catalog/public-profile.ts';
import type { Tx } from '../db/request-context.ts';

const Pair = CardRow.extend({
  status: ListingStatus.extract(['active', 'sold']),
  sellerId: z.uuid(),
  /** The payment that holds the pair, or held it last: a reservation that has run out stays written. */
  reservedPaymentId: z.uuid().nullable(),
  /** The buyer's own payment that has reserved or bought the pair. */
  ownPaymentId: z.uuid().nullable(),
  ownPaymentStatus: PaymentIntentStatus.nullable(),
});
export type Pair = z.infer<typeof Pair>;

/** The pairs of a cart as they are now, sorted into what can be bought and what cannot. */
export type Cart = Totals & {
  groups: SellerGroup<Pair>[];
  unavailable: {
    listingId: string;
    reason: UnavailableReason;
    /** The buyer's own payment that has the pair: it is theirs already, or about to be. */
    ownPaymentId: string | null;
  }[];
};

/** Off sale looks like never there: what has become of somebody's listing is nobody's business. */
function readPairs(tx: Tx, listingIds: readonly string[], buyerId: string | null): Promise<unknown> {
  return tx.$queryRaw`
    select ${CARD_COLUMNS}, l.seller_id as "sellerId", l.reserved_payment_id as "reservedPaymentId",
           own.id as "ownPaymentId", own.status::text as "ownPaymentStatus"
    from public.listings l
    join public.products p on p.id = l.product_id
    left join public.orders bought on bought.id = l.sold_order_id
    left join public.payments own
      on own.id = coalesce(bought.payment_id, l.reserved_payment_id) and own.buyer_id = ${buyerId}::uuid
    where l.id = any(${[...listingIds]}::uuid[]) and l.status in ('active', 'sold')`;
}

function reasonAgainst(pair: Pair | undefined, buyerId: string | null): UnavailableReason | null {
  if (!pair) return 'not_found';
  if (pair.sellerId === buyerId) return 'own_listing';
  if (pair.status === 'sold') return 'sold';
  // The buyer's own unfinished checkout is no obstacle: a new one takes its place.
  return pair.isReserved && pair.ownPaymentStatus !== 'requires_payment' ? 'reserved' : null;
}

/** Reads the cart and counts it (D2-4). Prices come from the listings and from nowhere else. */
export async function readCart(
  tx: Tx,
  listingIds: readonly string[],
  { buyerId, shippingFeeCzk }: { buyerId: string | null; shippingFeeCzk: number },
): Promise<Cart> {
  const rows = z.array(Pair).parse(await readPairs(tx, listingIds, buyerId));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const available: Pair[] = [];
  const unavailable: Cart['unavailable'] = [];
  for (const listingId of listingIds) {
    const pair = byId.get(listingId);
    const reason = reasonAgainst(pair, buyerId);
    if (reason !== null) unavailable.push({ listingId, reason, ownPaymentId: pair?.ownPaymentId ?? null });
    else if (pair) available.push({ ...pair, isReserved: false });
  }
  return { ...groupBySeller(available, shippingFeeCzk), unavailable };
}

/** The cart as api.yaml `CheckoutQuote`. */
export async function toQuote(tx: Tx, cart: Cart, publicApiUrl: string): Promise<CheckoutQuote> {
  const sellers = await getPublicProfiles(
    tx,
    cart.groups.map(({ sellerId }) => sellerId),
  );
  const { groups, unavailable, itemsCzk, shippingCzk, totalCzk } = cart;
  return {
    groups: groups.map(({ sellerId, pairs, ...totals }) => {
      const seller = sellers.get(sellerId);
      if (!seller) throw new Error('a seller has no profile');
      return { seller, listings: pairs.map((pair) => toCard(pair, publicApiUrl)), ...totals };
    }),
    unavailable: unavailable.map(({ listingId, reason }) => ({ listingId, reason })),
    itemsCzk,
    shippingCzk,
    totalCzk,
  };
}
