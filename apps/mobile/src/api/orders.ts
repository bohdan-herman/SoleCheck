import { Order, OrdersPage, type OrderStatus, type ShipOrderInput } from '@solecheck/contracts';
import { requestJson } from './client';

/** Orders of docs/api.yaml for their two sides; an admin has api/admin.ts. */
export type OrderSide = 'buyer' | 'seller';

const path = (id: string) => `/orders/${encodeURIComponent(id)}`;

export function fetchOrders(
  token: string,
  side: OrderSide,
  statuses: readonly OrderStatus[],
  cursor: string | null,
): Promise<OrdersPage> {
  const params = new URLSearchParams({ role: side });
  for (const status of statuses) params.append('status', status);
  if (cursor !== null) params.append('cursor', cursor);
  return requestJson(`/orders?${params.toString()}`, OrdersPage, { token });
}

export function fetchOrder(token: string, id: string): Promise<Order> {
  return requestJson(path(id), Order, { token });
}

/** `key` stays the same when the same decision is sent again. */
export function shipOrder(token: string, id: string, key: string, body: ShipOrderInput): Promise<Order> {
  return requestJson(`${path(id)}/ship`, Order, {
    method: 'POST',
    token,
    body,
    headers: { 'idempotency-key': key },
  });
}

export function confirmDelivery(token: string, id: string, key: string): Promise<Order> {
  return requestJson(`${path(id)}/confirm-delivery`, Order, {
    method: 'POST',
    token,
    headers: { 'idempotency-key': key },
  });
}
