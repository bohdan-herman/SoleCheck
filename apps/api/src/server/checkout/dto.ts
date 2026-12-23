import type { CancelReason, Order, Payment } from '@solecheck/contracts';
import { CancelReason as CancelReasonSchema } from '@solecheck/contracts';
import { isPublicListing, orderDisplayNumber, pairTitle } from '@solecheck/domain';
import type { Prisma } from '../../generated/prisma/client.ts';
import { getPublicProfiles } from '../catalog/public-profile.ts';
import type { Tx } from '../db/request-context.ts';
import { mediaUrl } from '../media/keys.ts';

const WITH_ITEMS = {
  items: {
    orderBy: { id: 'asc' },
    include: {
      listing: {
        select: {
          status: true,
          sizeEu: true,
          product: { select: { brand: true, model: true, colorway: true } },
          photos: { orderBy: { position: 'asc' }, take: 1, select: { thumbUrl: true } },
        },
      },
    },
  },
} as const satisfies Prisma.OrderInclude;
type OrderRow = Prisma.OrderGetPayload<{ include: typeof WITH_ITEMS }>;

export type OrderViewer = { userId: string; publicApiUrl: string };

const isoOf = (date: Date | null) => date?.toISOString() ?? null;
const reasonOf = (reason: string | null): CancelReason | null =>
  reason === null ? null : CancelReasonSchema.parse(reason);

/** `<listing>:<buyer>` → the conversation of the two about that pair. */
async function conversationsOf(tx: Tx, orders: readonly OrderRow[]): Promise<Map<string, string>> {
  const rows = await tx.conversation.findMany({
    where: {
      OR: orders.map(({ buyerId, items }) => ({
        buyerId,
        listingId: { in: items.map(({ listingId }) => listingId) },
      })),
    },
    select: { id: true, listingId: true, buyerId: true },
  });
  return new Map(rows.map(({ id, listingId, buyerId }) => [`${listingId}:${buyerId}`, id]));
}

/**
 * Orders as one of their two sides sees them (api.yaml `Order`). `where` is
 * the caller's to restrict to orders the viewer may see. Runs in the system
 * context, because the buyer has a right to the title of a pair that is no
 * longer public; a photo of such a pair stays with its seller.
 */
export async function readOrders(
  tx: Tx,
  where: Prisma.OrderWhereInput,
  { userId, publicApiUrl }: OrderViewer,
): Promise<Order[]> {
  const orders = await tx.order.findMany({ where, orderBy: { number: 'asc' }, include: WITH_ITEMS });
  if (orders.length === 0) return [];
  const people = await getPublicProfiles(
    tx,
    orders.flatMap(({ buyerId, sellerId }) => [buyerId, sellerId]),
  );
  const conversations = await conversationsOf(tx, orders);
  return orders.map((order): Order => {
    const [buyer, seller] = [people.get(order.buyerId), people.get(order.sellerId)];
    if (!buyer || !seller) throw new Error('a side of an order has no profile');
    const isSeller = order.sellerId === userId;
    return {
      id: order.id,
      number: Number(order.number),
      displayNumber: orderDisplayNumber(order.number),
      buyer,
      seller,
      items: order.items.map(({ id, listingId, priceCzk, listing }) => {
        const { status, sizeEu, product, photos } = listing;
        if (sizeEu === null) throw new Error('an ordered pair has no size');
        const thumbKey = isSeller || isPublicListing(status) ? photos[0]?.thumbUrl : undefined;
        return {
          id,
          listingId,
          conversationId: conversations.get(`${listingId}:${order.buyerId}`) ?? null,
          priceCzk,
          title: pairTitle(product),
          sizeEu: sizeEu.toNumber(),
          thumbUrl: thumbKey === undefined ? null : mediaUrl(publicApiUrl, thumbKey),
        };
      }),
      itemsCzk: order.itemsCzk,
      shippingCzk: order.shippingCzk,
      feeCzk: order.feeCzk,
      totalCzk: order.totalCzk,
      shippingMethod: order.shippingMethod,
      shippingAddress: order.shippingAddress,
      shippingPointId: order.shippingPointId,
      recipient: { name: order.recipientName, phone: order.recipientPhone, email: order.recipientEmail },
      trackingNumber: order.trackingNumber,
      paymentStatus: order.paymentStatus,
      status: order.status,
      cancelReason: reasonOf(order.cancelReason),
      cancelNote: order.cancelNote,
      deliveredBy: order.deliveredBy,
      refundedAt: isoOf(order.refundedAt),
      myRole: isSeller ? 'seller' : 'buyer',
      paidAt: isoOf(order.paidAt),
      shippedAt: isoOf(order.shippedAt),
      deliveredAt: isoOf(order.deliveredAt),
      cancelledAt: isoOf(order.cancelledAt),
      createdAt: order.createdAt.toISOString(),
    };
  });
}

export const WITH_ORDER_IDS = {
  orders: { select: { id: true }, orderBy: { number: 'asc' } },
} as const satisfies Prisma.PaymentInclude;

export function toPayment(payment: Prisma.PaymentGetPayload<{ include: typeof WITH_ORDER_IDS }>): Payment {
  return {
    id: payment.id,
    amountCzk: payment.amountCzk,
    status: payment.status,
    expiresAt: payment.expiresAt.toISOString(),
    orderIds: payment.orders.map(({ id }) => id),
    createdAt: payment.createdAt.toISOString(),
  };
}
