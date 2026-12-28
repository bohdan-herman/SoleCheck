import type { Order, OrderStatus, ShipOrderInput } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { confirmDelivery, fetchOrder, fetchOrders, shipOrder, type OrderSide } from '../../api/orders';
import { useSession } from '../../auth/session';
import { visitorKey } from '../listing-detail/useListing';
import { useStep, type StepTexts } from '../steps/useStep';
import { ORDER, ORDERS, ordersChanged } from './cache';

export const ORDER_CHANGED = 'Objednávka se mezitím změnila';

/** An order as a side sees it, or as an admin does: their answers differ. */
export type OrderScope = 'party' | 'admin';
export const orderKey = (id: string, visitor: string, scope: OrderScope) =>
  [ORDER, visitor, scope, id] as const;

/** Purchases or sales in these statuses, newest first. */
export function useOrders(side: OrderSide, statuses: readonly OrderStatus[]) {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [ORDERS, visitorKey(state), side, statuses],
    queryFn: ({ pageParam }) => withToken((token) => fetchOrders(token, side, statuses, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: state.status === 'signedIn',
  });
  return { query, orders: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

export function useOrder(id: string) {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: orderKey(id, visitorKey(state), 'party'),
    queryFn: () => withToken((token) => fetchOrder(token, id)),
    enabled: state.status === 'signedIn',
  });
}

/** Refusals after which the order on screen is no longer the real one. */
const CHANGED: StepTexts = { invalid_state: ORDER_CHANGED, not_found: ORDER_CHANGED };

/** Moves an order one step on, once (see `useStep`). */
export function useOrderStep(
  id: string,
  scope: OrderScope,
  { changed, failed }: { changed?: StepTexts; failed?: StepTexts } = {},
) {
  const { state } = useSession();
  const client = useQueryClient();
  return useStep<Order>({
    onDone: (order) => {
      client.setQueryData(orderKey(id, visitorKey(state), scope), order);
    },
    refresh: () => {
      ordersChanged(client);
    },
    changed: { ...CHANGED, ...changed },
    ...(failed ? { failed } : {}),
    // What becomes of the order is just being decided: the step may still make sense, or be done already.
    unsettled: ['refund_in_progress'],
  });
}

/** What the two sides can do with an order; neither of them can cancel it (D2-8). */
export function useOrderActions(id: string) {
  const { busy, run } = useOrderStep(id, 'party');
  return {
    busy,
    ship: (input: ShipOrderInput) =>
      run({ request: ['ship', input], send: (token, key) => shipOrder(token, id, key, input) }),
    confirm: () => run({ request: ['confirm'], send: (token, key) => confirmDelivery(token, id, key) }),
  };
}
