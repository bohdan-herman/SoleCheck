import type { Order, ShipOrderInput } from '@solecheck/contracts';
import { canTransitionOrder, type OrderActor, type OrderState } from '@solecheck/domain';
import { z } from 'zod';
import type { RuntimeConfig } from '../../config.ts';
import { Prisma, type Order as OrderRow } from '../../generated/prisma/client.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { idempotently } from '../security/idempotency.ts';
import { postRelease } from '../wallet/sales.ts';
import type { OrderViewer } from './dto.ts';
import { readOrder, SOLD } from './orders.ts';

/** What has happened to an order, for the people it concerns. */
export type OrderChange = { orderId: string; outcome: 'shipped' | 'delivered' | 'refunded' };

export type OrderDeps = {
  prisma: AppPrismaClient;
  config: RuntimeConfig;
  /** Called once for every change, after its commit, by whoever has made it. */
  onChange: (change: OrderChange) => void;
};

/** Whose order it has to be; an admin and the system may take any. */
type Owner = { buyerId: string } | { sellerId: string } | null;

function ownedBy(owner: Owner): Prisma.Sql {
  if (owner === null) return Prisma.sql`true`;
  return 'buyerId' in owner
    ? Prisma.sql`buyer_id = ${owner.buyerId}::uuid`
    : Prisma.sql`seller_id = ${owner.sellerId}::uuid and ${SOLD}`;
}

/**
 * The order, locked: of a confirmation, Cron, an admin and a refund that all
 * want the same order, each decides after the one before it has finished.
 * Whoever needs more locks takes the payment and the listings before the
 * order, and the accounts of the ledger after it. Somebody else's order is a
 * 404 like a missing one.
 */
export async function lockOrder(tx: Tx, orderId: string, owner: Owner): Promise<OrderRow> {
  const locked = await tx.$queryRaw<unknown[]>`
    select 1 from public.orders where id = ${orderId}::uuid and ${ownedBy(owner)} for update`;
  if (locked.length === 0) throw new ApiError(404, 'not_found');
  return tx.order.findUniqueOrThrow({ where: { id: orderId } });
}

type Move = {
  order: OrderRow;
  to: OrderState;
  actor: OrderActor;
  data: Omit<Prisma.OrderUncheckedUpdateManyInput, 'status'>;
};

/**
 * The only place that changes the status of a paid order (architecture.md
 * § 6.2). False when the state machine does not know the transition, or while
 * the money is on its way back to the buyer: then only the refund itself may
 * finish the order.
 */
export async function transitionOrder(tx: Tx, { order, to, actor, data }: Move): Promise<boolean> {
  const { id, status, paymentStatus, refundStartedAt } = order;
  const isRefunding = refundStartedAt !== null;
  if (paymentStatus !== 'paid' || isRefunding !== (to === 'cancelled')) return false;
  if (!canTransitionOrder(status, to, actor)) return false;
  const { count } = await tx.order.updateMany({
    where: { id, status, paymentStatus, refundStartedAt },
    data: { ...data, status: to },
  });
  return count === 1;
}

/** Why the order cannot take a step: its money is just going back, or the step does not follow. */
const refusalOf = ({ refundStartedAt }: OrderRow) =>
  new ApiError(409, refundStartedAt === null ? 'invalid_state' : 'refund_in_progress');

/** new → shipped; the number of the parcel is up to whoever ships it (D2-6). */
export async function shipOrder(
  tx: Tx,
  order: OrderRow,
  { actor, trackingNumber }: { actor: OrderActor; trackingNumber?: string | undefined },
): Promise<void> {
  const data = { shippedAt: new Date(), trackingNumber: trackingNumber ?? null };
  if (!(await transitionOrder(tx, { order, to: 'shipped', actor, data }))) throw refusalOf(order);
}

const DELIVERED_BY = { buyer: 'buyer', system: 'auto', admin: 'admin' } as const;

/** shipped → delivered, and with it the money of the seller, unless it is held for some days (D2-6). */
export async function deliverOrder(
  tx: Tx,
  order: OrderRow,
  { actor, holdDays }: { actor: keyof typeof DELIVERED_BY; holdDays: number },
): Promise<void> {
  const deliveredAt = new Date();
  const isReleased = holdDays === 0;
  const data = {
    deliveredAt,
    deliveredBy: DELIVERED_BY[actor],
    fundsReleasedAt: isReleased ? deliveredAt : null,
  };
  if (!(await transitionOrder(tx, { order, to: 'delivered', actor, data }))) throw refusalOf(order);
  if (isReleased) await postRelease(tx, order);
}

/** Only the id: the answer has the address of a person, which is read again every time. */
export const OrderRef = z.object({ orderId: z.uuid() });

type Request = {
  userId: string;
  key: string;
  route: string;
  orderId: string;
  /** What else decides about the request, from its body. */
  body?: Prisma.InputJsonObject;
  viewer: OrderViewer;
};

/** One step of an order, once per idempotency key; returns the order after it, also to a repeated request. */
export async function stepOnce(
  { prisma, config, onChange }: OrderDeps,
  { userId, key, route, orderId, body = {}, viewer }: Request,
  step: (tx: Tx) => Promise<OrderChange['outcome']>,
): Promise<Order> {
  const { order, changes } = await withSystemContext(prisma, async (tx) => {
    const changes: OrderChange[] = [];
    const input = { ...body, orderId };
    await idempotently(tx, { userId, key, route, input }, OrderRef, async () => {
      changes.push({ orderId, outcome: await step(tx) });
      return { orderId };
    });
    return { order: await readOrder(tx, orderId, viewer, config), changes };
  });
  changes.forEach(onChange);
  return order;
}

type PartyRequest = { userId: string; key: string; orderId: string };

/** `POST /orders/{id}/ship`: only its seller. */
export function shipOwnOrder(
  deps: OrderDeps,
  request: PartyRequest,
  { trackingNumber }: ShipOrderInput,
): Promise<Order> {
  const { userId, orderId } = request;
  return stepOnce(
    deps,
    {
      ...request,
      route: 'POST /orders/{orderId}/ship',
      body: { trackingNumber: trackingNumber ?? null },
      viewer: { as: 'party', userId },
    },
    async (tx) => {
      const order = await lockOrder(tx, orderId, { sellerId: userId });
      await shipOrder(tx, order, { actor: 'seller', trackingNumber });
      return 'shipped';
    },
  );
}

/** `POST /orders/{id}/confirm-delivery`: only its buyer. */
export function confirmOwnDelivery(deps: OrderDeps, request: PartyRequest): Promise<Order> {
  const { userId, orderId } = request;
  return stepOnce(
    deps,
    { ...request, route: 'POST /orders/{orderId}/confirm-delivery', viewer: { as: 'party', userId } },
    async (tx) => {
      const order = await lockOrder(tx, orderId, { buyerId: userId });
      await deliverOrder(tx, order, { actor: 'buyer', holdDays: deps.config.WALLET_HOLD_DAYS });
      return 'delivered';
    },
  );
}
