import type { Order, OrderStatus, ShipOrderInput } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import { errorNotice } from '../../api/error-notice';
import { confirmDelivery, fetchOrder, fetchOrders, shipOrder, type OrderSide } from '../../api/orders';
import { useSession } from '../../auth/session';
import { visitorKey } from '../listing-detail/useListing';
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

type Texts = Partial<Record<ApiError['code'], string>>;
/** Words of a screen for refusals: after `changed` ones the order on it is not the real one any more. */
type StepTexts = { changed?: Texts; failed?: Texts };
type Step = { request: unknown; send: (token: string, key: string) => Promise<Order> };
/** `changed`: somebody else has moved the order meanwhile, this step makes no sense any more. */
export type StepResult = { outcome: 'done' } | { outcome: 'changed' | 'failed'; text: string };

/** Refusals after which the order on screen is no longer the real one. */
const CHANGED: Texts = { invalid_state: ORDER_CHANGED, not_found: ORDER_CHANGED };

/**
 * Moves an order one step on; how it went is for the caller to say. A second
 * tap does nothing while the first one is on its way (null), and the same step
 * sent again after a lost answer keeps its key, so the server answers it
 * without doing it twice.
 */
export function useOrderStep(id: string, scope: OrderScope, texts: StepTexts = {}) {
  const { state, withToken } = useSession();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const isRunning = useRef(false);
  const attempt = useRef<{ request: string; key: string } | null>(null);

  async function run({ request, send }: Step): Promise<StepResult | null> {
    if (isRunning.current) return null;
    isRunning.current = true;
    setBusy(true);
    const body = JSON.stringify(request);
    if (attempt.current?.request !== body) attempt.current = { request: body, key: randomUUID() };
    const { key } = attempt.current;
    try {
      const order = await withToken((token) => send(token, key));
      client.setQueryData(orderKey(id, visitorKey(state), scope), order);
      ordersChanged(client);
      return { outcome: 'done' };
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      const changed = code === null ? undefined : { ...CHANGED, ...texts.changed }[code];
      if (changed !== undefined) {
        ordersChanged(client);
        return { outcome: 'changed', text: changed };
      }
      // What becomes of the order is just being decided: the step may still make sense, or be done already.
      if (code === 'refund_in_progress') ordersChanged(client);
      const failed = code === null ? undefined : texts.failed?.[code];
      return { outcome: 'failed', text: failed ?? errorNotice(error).text };
    } finally {
      isRunning.current = false;
      setBusy(false);
    }
  }

  return { busy, run };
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
