import type { ListOrdersQuery, Order, OrdersPage, OrderStatus, PaymentStatus } from '@solecheck/contracts';
import { z } from 'zod';
import type { RuntimeConfig } from '../../config.ts';
import { Prisma } from '../../generated/prisma/client.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from '../catalog/cursor.ts';
import { whereAll } from '../catalog/sql.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withRequestContext, withSystemContext, type Tx, type UserActor } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { readOrders, type OrderViewer } from './dto.ts';

export type OrderReader = { prisma: AppPrismaClient; config: RuntimeConfig; actor: UserActor };

/** Microseconds matter: the orders of one purchase have the same time, down to the last digit. */
const Timestamp = z.string().regex(/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const Position = z.object({ key: Timestamp.pipe(z.iso.datetime()), id: z.uuid() });
type Position = z.infer<typeof Position>;

/**
 * An order exists for its seller once it has really been paid; one paid too
 * late never becomes their sale. The words of the policy `orders_select` (0011).
 */
export const SOLD = Prisma.sql`payment_status <> 'pending' and paid_at is not null`;

export const SCOPES: Readonly<Record<ListOrdersQuery['role'], (userId: string) => Prisma.Sql>> = {
  // What was never paid is an abandoned cart, not a purchase (design.md § 6.8).
  buyer: (userId) => Prisma.sql`buyer_id = ${userId}::uuid and payment_status <> 'pending'`,
  seller: (userId) => Prisma.sql`seller_id = ${userId}::uuid and ${SOLD}`,
};

/**
 * Written out, not sent as parameters: only so can the planner prove that a
 * query fits one of the partial indexes of 0013.
 */
const STATUS: Readonly<Record<OrderStatus, Prisma.Sql>> = {
  new: Prisma.sql`'new'`,
  shipped: Prisma.sql`'shipped'`,
  delivered: Prisma.sql`'delivered'`,
  cancelled: Prisma.sql`'cancelled'`,
};
const PAYMENT_STATUS: Readonly<Record<PaymentStatus, Prisma.Sql>> = {
  pending: Prisma.sql`'pending'`,
  paid: Prisma.sql`'paid'`,
  refunded: Prisma.sql`'refunded'`,
};

type Filter = {
  /** Whose orders, in SQL. */
  scope: readonly Prisma.Sql[];
  status?: readonly OrderStatus[] | undefined;
  paymentStatus?: PaymentStatus | undefined;
};

/** One page of keys, the newest first, and one more to know whether there is another page. */
export function buildOrderKeys(
  { scope, status, paymentStatus }: Filter,
  at: Position | null,
  limit: number,
): Prisma.Sql {
  const conditions = [...scope];
  const [only, ...more] = (status ?? []).map((one) => STATUS[one]);
  if (only) {
    conditions.push(
      more.length === 0
        ? Prisma.sql`status = ${only}`
        : Prisma.sql`status in (${Prisma.join([only, ...more])})`,
    );
  }
  if (paymentStatus) conditions.push(Prisma.sql`payment_status = ${PAYMENT_STATUS[paymentStatus]}`);
  if (at) conditions.push(Prisma.sql`(created_at, id) < (${at.key}::timestamptz, ${at.id}::uuid)`);
  return Prisma.sql`
    select id, to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as key
    from public.orders ${whereAll(conditions)}
    order by created_at desc, id desc limit ${limit + 1}`;
}

/**
 * One page of orders. Which ones is decided with the rights of the caller
 * (RLS), what is in them is read by the system (`readOrders`).
 */
export async function pageOfOrders(
  { prisma, config, actor }: OrderReader,
  query: Omit<Filter, 'scope'> & { cursor?: string | undefined; limit: number },
  scope: Filter['scope'],
  viewer: OrderViewer,
): Promise<OrdersPage> {
  const fingerprint = await queryFingerprint(query);
  const at = query.cursor === undefined ? null : decodeCursor(query.cursor, fingerprint, Position);
  const keys = z
    .array(Position)
    .parse(
      await withRequestContext(prisma, actor, (tx) =>
        tx.$queryRaw(buildOrderKeys({ ...query, scope }, at, query.limit)),
      ),
    );
  const page = keys.slice(0, query.limit);
  const last = page.at(-1);
  if (!last) return { items: [], nextCursor: null };
  const ids = page.map(({ id }) => id);
  const orders = await withSystemContext(prisma, (tx) => readOrders(tx, { id: { in: ids } }, viewer, config));
  const byId = new Map(orders.map((order) => [order.id, order]));
  return {
    items: ids.flatMap((id) => byId.get(id) ?? []),
    nextCursor: keys.length > query.limit ? encodeCursor(fingerprint, last) : null,
  };
}

/** `GET /orders`: purchases or sales of the caller. An admin gets their own as well, nobody else's. */
export function listOrders(reader: OrderReader, query: ListOrdersQuery): Promise<OrdersPage> {
  const { userId } = reader.actor;
  return pageOfOrders(reader, query, [SCOPES[query.role](userId)], { as: 'party', userId });
}

/** The order as `viewer` sees it; the caller has made sure that they may. */
export async function readOrder(
  tx: Tx,
  orderId: string,
  viewer: OrderViewer,
  config: RuntimeConfig,
): Promise<Order> {
  const [order] = await readOrders(tx, { id: orderId }, viewer, config);
  if (!order) throw new ApiError(404, 'not_found');
  return order;
}

/** `GET /orders/{id}`: for its buyer and, once it is paid, its seller; to anybody else it is not there. */
export async function getOrder({ prisma, config, actor }: OrderReader, orderId: string): Promise<Order> {
  const { userId } = actor;
  const isMine = await withRequestContext(
    prisma,
    actor,
    (tx) => tx.$queryRaw<unknown[]>`
      select 1 from public.orders
      where id = ${orderId}::uuid
        and (buyer_id = ${userId}::uuid or (seller_id = ${userId}::uuid and ${SOLD}))`,
  );
  if (isMine.length === 0) throw new ApiError(404, 'not_found');
  return withSystemContext(prisma, (tx) => readOrder(tx, orderId, { as: 'party', userId }, config));
}
