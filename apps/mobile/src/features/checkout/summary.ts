import type { CheckoutQuote, CheckoutSession } from '@solecheck/contracts';
import { formatCzk, formatSize, pairTitle } from '@solecheck/domain';

export type SummaryGroup = {
  key: string;
  text: string;
  pairs: { id: string; title: string; size: string | null; thumbUrl: string | null }[];
};
export type Summary = { groups: SummaryGroup[]; listingIds: string[]; totalCzk: number };

/** «Prodejce Tomáš: 5 890 Kč + doprava 100 Kč». */
function groupText(name: string, sums: { itemsCzk: number; shippingCzk: number }): string {
  return `Prodejce ${name}: ${formatCzk(sums.itemsCzk)} + doprava ${formatCzk(sums.shippingCzk)}`;
}

/** Before the payment starts: what the cart would cost now. */
export function summaryOfQuote({ groups, totalCzk }: CheckoutQuote): Summary {
  return {
    groups: groups.map(({ seller, listings, ...sums }) => ({
      key: seller.id,
      text: groupText(seller.name, sums),
      pairs: listings.map(({ id, product, sizeEu, thumbUrl }) => ({
        id,
        title: pairTitle(product),
        size: sizeEu === null ? null : formatSize('EU', sizeEu),
        thumbUrl,
      })),
    })),
    listingIds: groups.flatMap(({ listings }) => listings.map(({ id }) => id)),
    totalCzk,
  };
}

/** After that: what is reserved and will be paid, whatever happens to the cart. */
export function summaryOfOrders({ orders, payment }: CheckoutSession): Summary {
  return {
    groups: orders.map(({ id, seller, items, ...sums }) => ({
      key: id,
      text: groupText(seller.name, sums),
      pairs: items.map(({ listingId, title, sizeEu, thumbUrl }) => ({
        id: listingId,
        title,
        size: formatSize('EU', sizeEu),
        thumbUrl,
      })),
    })),
    listingIds: orders.flatMap(({ items }) => items.map(({ listingId }) => listingId)),
    totalCzk: payment.amountCzk,
  };
}
