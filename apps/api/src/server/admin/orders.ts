import type { AdminOrdersQuery, Order, OrdersPage, SetOrderStatusInput } from '@solecheck/contracts';
import type { z } from 'zod';
import { deliverOrder, lockOrder, shipOrder, stepOnce, type OrderDeps } from '../checkout/fulfil.ts';
import { pageOfOrders, readOrder, type OrderReader } from '../checkout/orders.ts';
import { withSystemContext } from '../db/request-context.ts';
import { writeAudit } from './audit.ts';

/** Orders for administrators (AD10, AD11). Routes let only admins in; cancelling is in checkout/refund.ts. */
const ADMIN = { as: 'admin' } as const;

/** `GET /admin/orders`: everybody's, also those that were never paid. */
export function listAllOrders(reader: OrderReader, query: AdminOrdersQuery): Promise<OrdersPage> {
  return pageOfOrders(reader, query, [], ADMIN);
}

/** `GET /admin/orders/{id}`. */
export function getAnyOrder({ prisma, config }: OrderReader, orderId: string): Promise<Order> {
  return withSystemContext(prisma, (tx) => readOrder(tx, orderId, ADMIN, config));
}

type Request = { adminId: string; key: string; orderId: string };

/**
 * `POST /admin/orders/{id}/status`: a step the seller or the buyer has not
 * taken themselves. The state machine is the same for an admin (§ 6.2).
 */
export function setOrderStatus(
  deps: OrderDeps,
  { adminId, key, orderId }: Request,
  { status, note }: z.output<typeof SetOrderStatusInput>,
): Promise<Order> {
  return stepOnce(
    deps,
    {
      userId: adminId,
      key,
      route: 'POST /admin/orders/{orderId}/status',
      orderId,
      body: { status, note: note ?? null },
      viewer: ADMIN,
    },
    async (tx) => {
      const order = await lockOrder(tx, orderId, null);
      if (status === 'shipped') await shipOrder(tx, order, { actor: 'admin' });
      else await deliverOrder(tx, order, { actor: 'admin', holdDays: deps.config.WALLET_HOLD_DAYS });
      await writeAudit(tx, {
        actorId: adminId,
        action: 'order.status',
        targetType: 'order',
        targetId: orderId,
        // The note is for other admins, and this is the only place that keeps it.
        data: { from: order.status, to: status, ...(note ? { note } : {}) },
      });
      return status;
    },
  );
}
