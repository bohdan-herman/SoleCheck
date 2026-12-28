import type { CancelOrderInput, Order } from '@solecheck/contracts';
import { z } from 'zod';
import type { Order as OrderRow } from '../../generated/prisma/client.ts';
import { writeAudit } from '../admin/audit.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { transitionListing } from '../listings/transition.ts';
import { ApiError } from '../security/errors.ts';
import { idempotently } from '../security/idempotency.ts';
import { errorFields } from '../security/error-code.ts';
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
 *
 * One request at a time does this: it holds a claim on the order, and only the
 * holder may take the mark back. A claim ends with its request, or runs out if
 * the Worker has died. Money that has gone back counts whoever has learnt it.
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
  /** Ours alone; the order has another one as soon as somebody else has taken over. */
  claim: string;
  adminId: string;
  decision: Decision;
};

type Decision = z.output<typeof CancelOrderInput>;

/** A Worker that has not finished for this long is dead; then an admin or Cron may take over. */
export const CLAIM_SECONDS = 120;

const invalidState = () => new ApiError(409, 'invalid_state');
const inProgress = () => new ApiError(409, 'refund_in_progress');

/** Refuses what cannot be cancelled. An unpaid order is not up to an admin: it ends with its payment. */
function assertRefundable({ status, paymentStatus }: OrderRow): void {
  // Delivered is the end for the money, also while `WALLET_HOLD_DAYS` holds it (§ 6.2).
  if (status === 'delivered') throw new ApiError(409, 'funds_released');
  if (paymentStatus !== 'paid') throw invalidState();
}

/** What the mark says: who wants the money back, why, and what is to become of the pairs. */
const markOf = (adminId: string, { reason, relistListing }: Decision) => ({
  refundRequestedBy: adminId,
  refundRelist: relistListing,
  cancelNote: reason,
});

/** Refuses while somebody else is just asking Stripe about the same order. */
async function claimRefund(tx: Tx, orderId: string): Promise<string> {
  const claim = crypto.randomUUID();
  const count = await tx.$executeRaw`
    update public.orders set refund_claim = ${claim}::uuid, refund_claimed_at = clock_timestamp()
    where id = ${orderId}::uuid
      and (refund_claim is null
        or refund_claimed_at <= clock_timestamp() - make_interval(secs => ${CLAIM_SECONDS}::int))`;
  if (count === 0) throw inProgress();
  return claim;
}

/** Marks the order, or joins a refund nobody is working on any more; the newest decision about it counts. */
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
      ...markOf(adminId, decision),
    },
  });
  return {
    claim: await claimRefund(tx, order.id),
    adminId,
    decision,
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
 * The money is back although the mark is not there any more: somebody who has
 * taken over was refused. The order still has to end, as this admin wanted.
 */
async function markAgain(tx: Tx, { orderId, adminId, decision }: Refund): Promise<OrderRow> {
  log('error', { event: 'refund_mark_restored', orderId });
  return tx.order.update({
    where: { id: orderId },
    data: { refundStartedAt: new Date(), ...markOf(adminId, decision) },
  });
}

/** `delivered`: too late, the seller has the money as well. */
type Ending = 'cancelled now' | 'cancelled before' | 'delivered';

/**
 * Stripe has given the money back: the order ends in one transaction, whoever
 * holds the claim by now. Of several that come here at once, one ends it.
 */
async function complete(tx: Tx, refund: Refund): Promise<Ending> {
  const { orderId, attempt } = refund;
  const { paymentId } = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  await tx.$queryRaw`select 1 from public.payments where id = ${paymentId}::uuid for update`;
  await lockPairs(tx, paymentId);
  const found = await lockOrder(tx, orderId, null);
  if (found.status === 'cancelled') return 'cancelled before';
  if (found.status === 'delivered') return 'delivered';
  const order = found.refundStartedAt === null ? await markAgain(tx, refund) : found;
  const { refundRequestedBy: adminId, refundRelist } = order;
  const now = new Date();
  const data = {
    paymentStatus: 'refunded',
    cancelReason: 'admin',
    cancelledAt: now,
    refundedAt: now,
    refundStartedAt: null,
    refundClaim: null,
    refundClaimedAt: null,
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
  return 'cancelled now';
}

/** Nothing has been given back: the order goes on as if nobody had tried. False when it is not ours to say. */
async function takeBack(tx: Tx, { orderId, claim }: Refund): Promise<boolean> {
  const { count } = await tx.order.updateMany({
    where: { id: orderId, refundClaim: claim },
    data: {
      refundStartedAt: null,
      refundRequestedBy: null,
      refundRelist: null,
      cancelNote: null,
      refundClaim: null,
      refundClaimedAt: null,
    },
  });
  return count === 1;
}

/** We do not know how it has ended and have stopped asking: the admin may go on at once, Cron a little later. */
async function letGo({ prisma }: RefundDeps, { orderId, claim }: Refund): Promise<void> {
  try {
    await withSystemContext(prisma, (tx) =>
      tx.order.updateMany({ where: { id: orderId, refundClaim: claim }, data: { refundClaim: null } }),
    );
  } catch {
    // The claim runs out by itself.
    log('warn', { event: 'refund_claim_kept', orderId });
  }
}

/** Stripe has given the money back; from here on a failure of ours must at least be seen. */
async function record({ prisma, onChange }: RefundDeps, refund: Refund): Promise<void> {
  const { orderId } = refund;
  let ending: Ending;
  try {
    ending = await withSystemContext(prisma, (tx) => complete(tx, refund));
  } catch (error) {
    log('error', { event: 'refund_not_recorded', orderId });
    throw error;
  }
  if (ending === 'cancelled now') onChange({ orderId, outcome: 'refunded' });
  if (ending !== 'delivered') return;
  // Both have the money now, and only a person can sort that out.
  log('error', { event: 'refund_after_delivery', orderId });
  throw new ApiError(409, 'funds_released');
}

/** From the mark to the end. Throws when Stripe has refused, or when nobody knows what it has done. */
async function carryOut(deps: RefundDeps, refund: Refund): Promise<void> {
  const { orderId } = refund;
  try {
    const refusal = await deps.stripe().refundOrder(refund);
    if (refusal === null) {
      await record(deps, refund);
      return;
    }
    log('error', { event: 'refund_refused', orderId, errorCode: refusal });
    const isOurs = await withSystemContext(deps.prisma, (tx) => takeBack(tx, refund));
    // Somebody has taken over: how it ends is up to them.
    if (!isOurs) throw inProgress();
    throw new PaymentProviderError(refusal, false);
  } catch (error) {
    await letGo(deps, refund);
    throw error;
  }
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

/** Each of them asks Stripe once or twice; the rest waits for the next run. */
const MAX_PER_RUN = 50;

const Unfinished = z.array(
  z.object({
    orderId: z.uuid(),
    intentId: z.string(),
    amountCzk: z.number().int(),
    attempt: z.number().int(),
    claim: z.uuid(),
    adminId: z.uuid(),
    reason: z.string(),
    relistListing: z.boolean(),
  }),
);

/**
 * The one not looked at for the longest time, also when its claim was given
 * up: the admin may be just trying again. From now on it is the last, so it
 * cannot block the others.
 */
async function takeUnfinished(tx: Tx): Promise<Refund | null> {
  const [found] = Unfinished.parse(
    await tx.$queryRaw`
      update public.orders o
      set refund_claim = ${crypto.randomUUID()}::uuid, refund_claimed_at = clock_timestamp()
      from public.payments p
      where p.id = o.payment_id and o.id = (
        select id from public.orders
        where refund_started_at is not null
          and refund_claimed_at <= clock_timestamp() - make_interval(secs => ${CLAIM_SECONDS}::int)
        order by refund_claimed_at limit 1 for update skip locked)
      returning o.id as "orderId", p.stripe_payment_intent_id as "intentId", o.total_czk as "amountCzk",
        o.refund_attempts as attempt, o.refund_claim as claim, o.refund_requested_by as "adminId",
        o.cancel_note as reason, o.refund_relist as "relistListing"`,
  );
  if (!found) return null;
  const { reason, relistListing, ...refund } = found;
  return { ...refund, isRepeated: true, decision: { reason, relistListing } };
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
      ...errorFields(error),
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
