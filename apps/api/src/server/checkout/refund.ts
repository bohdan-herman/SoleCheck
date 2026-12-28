import type { CancelOrderInput, Order } from '@solecheck/contracts';
import { z } from 'zod';
import type { Order as OrderRow } from '../../generated/prisma/client.ts';
import { writeAudit } from '../admin/audit.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { transitionListing } from '../listings/transition.ts';
import { ApiError } from '../security/errors.ts';
import { idempotently } from '../security/idempotency.ts';
import { log } from '../security/log.ts';
import { PaymentProviderError, type StripeGateway } from '../stripe/client.ts';
import { postRefund } from '../wallet/sales.ts';
import { lockOrder, OrderRef, transitionOrder, type OrderDeps } from './fulfil.ts';
import { readOrder } from './orders.ts';
import { lockPairs } from './unpaid.ts';

/**
 * The cancellation of a paid order (architecture.md § 7.2, D2-8). Stripe
 * cannot be a part of our transaction, so there are two of them:
 *
 *  1. The order is marked: its money is on its way back. From now on nobody can
 *     ship it, confirm it or release its money.
 *  2. Stripe gives back the amount of this order.
 *  3. The order ends, the ledger is reversed and the pairs go back on sale.
 *
 * A clear refusal of Stripe takes the mark back. After anything else (no
 * answer, a crash of ours) the mark stays, and the admin or Cron goes on from
 * it: the refund says of which order it is, so it is never made twice.
 */
export type RefundDeps = OrderDeps & { stripe: () => StripeGateway };

/** A refund that has begun: everything the next steps need, whoever takes them. */
type Refund = {
  orderId: string;
  intentId: string;
  amountCzk: number;
  /** Every new attempt has a new number: Stripe repeats even its refusals to the same key. */
  attempt: number;
  /** Somebody has asked Stripe before, and we may not know what it has said. */
  isRepeated: boolean;
};

type Decision = z.output<typeof CancelOrderInput>;

const invalidState = () => new ApiError(409, 'invalid_state');

/** Refuses what cannot be cancelled. An unpaid order is not up to an admin: it ends with its payment. */
function assertRefundable({ status, paymentStatus }: OrderRow): void {
  // Delivered is the end for the money, also while `WALLET_HOLD_DAYS` holds it (§ 6.2).
  if (status === 'delivered') throw new ApiError(409, 'funds_released');
  if (paymentStatus !== 'paid') throw invalidState();
}

/** Marks the order, or joins a refund that has not been finished; the newest decision about it counts. */
async function begin(tx: Tx, order: OrderRow, adminId: string, decision: Decision): Promise<Refund> {
  assertRefundable(order);
  const { stripePaymentIntentId: intentId } = await tx.payment.findUniqueOrThrow({
    where: { id: order.paymentId },
  });
  if (intentId === null) throw new Error('a paid order has no PaymentIntent');
  const isJoined = order.refundStartedAt !== null;
  const attempt = isJoined ? order.refundAttempts : order.refundAttempts + 1;
  await tx.order.update({
    where: { id: order.id },
    data: {
      refundStartedAt: order.refundStartedAt ?? new Date(),
      refundAttempts: attempt,
      refundRequestedBy: adminId,
      refundRelist: decision.relistListing,
      cancelNote: decision.reason,
    },
  });
  return {
    orderId: order.id,
    intentId,
    amountCzk: order.totalCzk,
    attempt,
    isRepeated: isJoined || attempt > 1,
  };
}

/** The pairs go back to the catalogue without a trace of the order (§ 6.1 sold → active). */
async function relist(tx: Tx, orderId: string): Promise<void> {
  const listings = await tx.listing.findMany({
    where: { soldOrderId: orderId },
    select: { id: true, status: true, version: true },
  });
  for (const listing of listings) {
    const isActive = await transitionListing(tx, {
      listing,
      to: 'active',
      actor: 'system',
      data: { soldOrderId: null },
    });
    // The buyer's money is gone from us already: the order has to end whatever is with the pair.
    if (!isActive) log('error', { event: 'relist_failed', orderId, listingId: listing.id });
  }
}

/** The payment knows whether anything of it is left. */
async function updatePayment(tx: Tx, paymentId: string): Promise<void> {
  const rest = await tx.order.count({ where: { paymentId, paymentStatus: { not: 'refunded' } } });
  await tx.payment.update({
    where: { id: paymentId },
    data: { status: rest === 0 ? 'refunded' : 'partially_refunded' },
  });
}

/**
 * Stripe has given the money back: the order ends in one transaction. True for
 * whoever has done it; of several that come here at once, it is one.
 */
async function complete(tx: Tx, { orderId, attempt }: Refund): Promise<boolean> {
  const { paymentId } = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  await tx.$queryRaw`select 1 from public.payments where id = ${paymentId}::uuid for update`;
  await lockPairs(tx, paymentId);
  const order = await lockOrder(tx, orderId, null);
  if (order.status === 'cancelled') return false;
  const { refundRequestedBy: adminId, refundRelist } = order;
  const now = new Date();
  const data = {
    paymentStatus: 'refunded',
    cancelReason: 'admin',
    cancelledAt: now,
    refundedAt: now,
    refundStartedAt: null,
  } as const;
  const isCancelled = await transitionOrder(tx, { order, to: 'cancelled', actor: 'admin', data });
  if (!isCancelled || adminId === null) throw new Error('a refunded order could not be cancelled');
  await updatePayment(tx, paymentId);
  await postRefund(tx, order, adminId);
  if (refundRelist) await relist(tx, orderId);
  await writeAudit(tx, {
    actorId: adminId,
    action: 'order.cancel',
    targetType: 'order',
    targetId: orderId,
    // The reason stays with the order (`cancel_note`).
    data: { from: order.status, totalCzk: order.totalCzk, isRelisted: refundRelist === true, attempt },
  });
  return true;
}

/** Nothing has been given back: the order goes on as if nobody had tried. */
async function takeBack(tx: Tx, { orderId, attempt }: Refund): Promise<void> {
  await tx.order.updateMany({
    where: { id: orderId, refundAttempts: attempt, refundStartedAt: { not: null } },
    data: { refundStartedAt: null, refundRequestedBy: null, refundRelist: null, cancelNote: null },
  });
}

/** From the mark to the end. Throws when Stripe has refused, or when nobody knows what it has done. */
async function carryOut({ prisma, stripe, onChange }: RefundDeps, refund: Refund): Promise<void> {
  const { orderId } = refund;
  const refusal = await stripe().refundOrder(refund);
  if (refusal !== null) {
    await withSystemContext(prisma, (tx) => takeBack(tx, refund));
    log('error', { event: 'refund_refused', orderId, errorCode: refusal });
    throw new PaymentProviderError(refusal, false);
  }
  const isDone = await withSystemContext(prisma, (tx) => complete(tx, refund));
  if (isDone) onChange({ orderId, outcome: 'refunded' });
}

type Request = { adminId: string; key: string; orderId: string };
const ROUTE = 'POST /admin/orders/{orderId}/cancel';

/** Remembers the key; a repeated one with another decision is refused. */
async function isNewRequest(
  tx: Tx,
  request: Parameters<typeof idempotently>[1],
  orderId: string,
): Promise<boolean> {
  const calls: string[] = [];
  await idempotently(tx, request, OrderRef, () => {
    calls.push(orderId);
    return Promise.resolve({ orderId });
  });
  return calls.length > 0;
}

/**
 * `POST /admin/orders/{id}/cancel`. The key only recognises a repeated request:
 * how far the refund has come is written on the order, so the same request sent
 * again goes on from there, or gets the order that is cancelled by now.
 */
export async function cancelOrder(
  deps: RefundDeps,
  { adminId, key, orderId }: Request,
  decision: Decision,
): Promise<Order> {
  // Without a usable key of Stripe nothing begins.
  deps.stripe();
  const refund = await withSystemContext(deps.prisma, async (tx) => {
    const input = { orderId, ...decision };
    const isRepeated = !(await isNewRequest(tx, { userId: adminId, key, route: ROUTE, input }, orderId));
    const order = await lockOrder(tx, orderId, null);
    if (isRepeated && order.status === 'cancelled') return null;
    return begin(tx, order, adminId, decision);
  });
  if (refund !== null) await carryOut(deps, refund);
  return withSystemContext(deps.prisma, (tx) => readOrder(tx, orderId, { as: 'admin' }, deps.config));
}

/** An admin still waits for the answer for this long; after that it is up to Cron. */
const PATIENCE_MINUTES = 2;
/** Each of them asks Stripe once or twice; the rest waits for the next run. */
const MAX_PER_RUN = 50;

const Unfinished = z.array(
  z.object({
    orderId: z.uuid(),
    intentId: z.string(),
    amountCzk: z.number().int(),
    attempt: z.number().int(),
  }),
);

/** The one not looked at for the longest time; from now on it is the last, so it cannot block the others. */
async function takeUnfinished(tx: Tx): Promise<Refund | null> {
  const [found] = Unfinished.parse(
    await tx.$queryRaw`
      update public.orders o set updated_at = now()
      from public.payments p
      where p.id = o.payment_id and o.id = (
        select id from public.orders
        where refund_started_at is not null
          and updated_at <= now() - make_interval(mins => ${PATIENCE_MINUTES}::int)
        order by updated_at limit 1 for update skip locked)
      returning o.id as "orderId", p.stripe_payment_intent_id as "intentId", o.total_czk as "amountCzk",
        o.refund_attempts as attempt`,
  );
  return found ? { ...found, isRepeated: true } : null;
}

/** Whether to go on with the next one. */
async function finish(deps: RefundDeps, prisma: AppPrismaClient): Promise<boolean> {
  const refund = await withSystemContext(prisma, takeUnfinished);
  if (refund === null) return false;
  const { orderId } = refund;
  try {
    await carryOut(deps, refund);
    log('info', { event: 'refund_finished', orderId });
  } catch (error) {
    log('error', {
      event: 'refund_unfinished',
      orderId,
      errorName: error instanceof Error ? error.name : 'unknown',
    });
    // Stripe is down: the others would only wait for it one after another.
    if (error instanceof PaymentProviderError && error.isOutage) return false;
  }
  return true;
}

/** Cron: refunds that have begun and nobody knows how they have ended. */
export async function finishRefunds(deps: RefundDeps): Promise<void> {
  for (let count = 0; count < MAX_PER_RUN; count += 1) {
    if (!(await finish(deps, deps.prisma))) return;
  }
}
