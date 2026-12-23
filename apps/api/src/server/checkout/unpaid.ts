import type { CancelReason } from '@solecheck/contracts';
import type { Tx } from '../db/request-context.ts';

/**
 * The pairs of a payment, locked. Everybody locks listings in the order of
 * their ids, and a payment before its listings, so nobody waits in a circle.
 */
export async function lockPairs(tx: Tx, paymentId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    select l.id from public.listings l
    where l.id in (select i.listing_id from public.order_items i join public.orders o on o.id = i.order_id
                   where o.payment_id = ${paymentId}::uuid)
    order by l.id for update`;
  return rows.map(({ id }) => id);
}

/** Pairs this payment still holds go back on sale; one that has gone to somebody else is left alone. */
export async function releasePairs(tx: Tx, paymentId: string): Promise<void> {
  const pairs = await lockPairs(tx, paymentId);
  await tx.listing.updateMany({
    where: { id: { in: pairs }, reservedPaymentId: paymentId },
    data: { reservedPaymentId: null, reservedUntil: null },
  });
}

/**
 * The payment, its orders and its reservation end together. False when it has
 * ended before, or when it has a PaymentIntent and must not: then only Stripe
 * knows whether it is still unpaid.
 */
export async function endUnpaid(
  tx: Tx,
  paymentId: string,
  reason: CancelReason,
  { onlyWithoutIntent = false }: { onlyWithoutIntent?: boolean } = {},
): Promise<boolean> {
  const { count } = await tx.payment.updateMany({
    where: {
      id: paymentId,
      status: { in: ['requires_payment', 'processing'] },
      ...(onlyWithoutIntent ? { stripePaymentIntentId: null } : {}),
    },
    data: { status: 'canceled' },
  });
  if (count === 0) return false;
  await releasePairs(tx, paymentId);
  await tx.order.updateMany({
    where: { paymentId, status: 'new', paymentStatus: 'pending' },
    data: { status: 'cancelled', cancelReason: reason, cancelledAt: new Date() },
  });
  return true;
}
