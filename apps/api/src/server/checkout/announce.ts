import type { ServerEvent } from '@solecheck/contracts';
import { orderDisplayNumber } from '@solecheck/domain';
import type { Prisma } from '../../generated/prisma/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import { announceListing } from '../listings/announce.ts';
import { modelsOf, WITH_MODELS } from '../notify/compose.ts';
import { deliverBadges, quietly, type Delivery } from '../notify/delivery.ts';
import { enqueueNotification } from '../notify/job.ts';
import { cancelledMail, soldMail } from '../notify/mail-templates.ts';
import type { Mailer } from '../notify/mailer.ts';
import type { OrderChange } from './fulfil.ts';
import type { PaymentChange } from './settle.ts';

export type AnnounceDeps = {
  delivery: Delivery;
  /** Built only when there is a mail to send. */
  mailer: () => Mailer;
};

const FOR_NEWS = {
  ...WITH_MODELS,
  buyer: { select: { email: true } },
  seller: { select: { email: true } },
  soldListings: { select: { id: true } },
} as const satisfies Prisma.OrderInclude;
type NewsOrder = Prisma.OrderGetPayload<{ include: typeof FOR_NEWS }>;

function eventOf({ id, status, paymentStatus }: NewsOrder): ServerEvent {
  return { type: 'order.updated', data: { orderId: id, status, paymentStatus } };
}

/** «Prodáno: {model}» for the seller (design.md § 3.4): on the open app, or as a push, and always by mail. */
async function tellSeller({ delivery, mailer }: AnnounceDeps, order: NewsOrder): Promise<void> {
  const { sellerId, soldListings, seller, number } = order;
  const reached = await delivery.hub.deliver(sellerId, [eventOf(order)]);
  if (reached > 0) await deliverBadges(delivery, sellerId);
  else await enqueueNotification(delivery.queue, { kind: 'order', orderId: order.id, event: 'sold' });
  await Promise.all(soldListings.map(({ id }) => announceListing(delivery, id)));
  await quietly('order_sold_mail', async () => {
    const mail = soldMail({ models: modelsOf(order.items), displayNumber: orderDisplayNumber(number) });
    await mailer().send({ ...mail, to: seller.email });
  });
}

/** The buyer follows the payment themselves on K5; only money that comes back is news. */
async function tellBuyer({ delivery }: AnnounceDeps, orders: readonly NewsOrder[], isRefund: boolean) {
  const [first] = orders;
  if (!first) return;
  const reached = await delivery.hub.deliver(first.buyerId, orders.map(eventOf));
  // One payment, one refund, one notification, however many orders there were.
  if (reached === 0 && isRefund) {
    await enqueueNotification(delivery.queue, { kind: 'order', orderId: first.id, event: 'refunded' });
  }
}

/** Tells both sides what has happened to a payment. A seller hears only of orders that were really paid. */
export function announcePayment(deps: AnnounceDeps, { paymentId, outcome }: PaymentChange): Promise<void> {
  return quietly('order.updated', async () => {
    const orders = await withSystemContext(deps.delivery.prisma, (tx) =>
      tx.order.findMany({ where: { paymentId }, orderBy: { number: 'asc' }, include: FOR_NEWS }),
    );
    await tellBuyer(deps, orders, outcome === 'refunded');
    if (outcome === 'sold') await Promise.all(orders.map((order) => tellSeller(deps, order)));
  });
}

/** The app of one of the two sides; false when none of its devices is open. */
async function updateApp(delivery: Delivery, userId: string, order: NewsOrder): Promise<boolean> {
  const reached = await delivery.hub.deliver(userId, [eventOf(order)]);
  if (reached > 0) await deliverBadges(delivery, userId);
  return reached > 0;
}

/** Money that comes back is said also by mail; the pairs may be on sale again. */
async function tellRefund({ delivery, mailer }: AnnounceDeps, order: NewsOrder): Promise<void> {
  const { items, buyer, number, totalCzk } = order;
  await Promise.all(items.map(({ listingId }) => announceListing(delivery, listingId)));
  await quietly('order_cancelled_mail', async () => {
    const displayNumber = orderDisplayNumber(number);
    await mailer().send({
      ...cancelledMail({ models: modelsOf(items), displayNumber, totalCzk }),
      to: buyer.email,
    });
  });
}

/**
 * Tells both sides what has happened to a paid order. On the open app always;
 * as a push only what design.md § 3.4 has words for.
 */
export function announceOrder(deps: AnnounceDeps, { orderId, outcome }: OrderChange): Promise<void> {
  const { delivery } = deps;
  return quietly('order.updated', async () => {
    const order = await withSystemContext(delivery.prisma, (tx) =>
      tx.order.findUniqueOrThrow({ where: { id: orderId }, include: FOR_NEWS }),
    );
    const [hasReachedBuyer] = await Promise.all([
      updateApp(delivery, order.buyerId, order),
      updateApp(delivery, order.sellerId, order),
    ]);
    if (!hasReachedBuyer && outcome !== 'delivered') {
      await enqueueNotification(delivery.queue, { kind: 'order', orderId, event: outcome });
    }
    if (outcome === 'refunded') await tellRefund(deps, order);
  });
}
