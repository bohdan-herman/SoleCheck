import type { CancelReason } from '@solecheck/contracts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import type { StripeGateway } from '../stripe/client.ts';

export type PaymentDeps = { prisma: AppPrismaClient; stripe: StripeGateway };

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
async function releasePairs(tx: Tx, paymentId: string): Promise<void> {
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

/**
 * Cancels an unpaid payment, at Stripe first: while it can be paid there, its
 * pairs must stay reserved. False when it can no longer be canceled, because
 * it is paid or being processed.
 */
export async function cancelPayment(
  { prisma, stripe }: PaymentDeps,
  paymentId: string,
  reason: CancelReason,
): Promise<boolean> {
  const withoutIntent = await withSystemContext(prisma, (tx) =>
    endUnpaid(tx, paymentId, reason, { onlyWithoutIntent: true }),
  );
  if (withoutIntent) return true;
  const { status, stripePaymentIntentId } = await withSystemContext(prisma, (tx) =>
    tx.payment.findUniqueOrThrow({ where: { id: paymentId } }),
  );
  if (status === 'canceled') return true;
  if (stripePaymentIntentId === null || status !== 'requires_payment') return false;
  const intent = await stripe.cancelIntent(stripePaymentIntentId, reason);
  if (intent.status !== 'canceled') return false;
  await withSystemContext(prisma, (tx) => endUnpaid(tx, paymentId, reason));
  return true;
}
