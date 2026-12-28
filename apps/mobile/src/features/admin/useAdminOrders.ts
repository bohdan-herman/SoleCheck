import type { CancelOrderInput, SetOrderStatusInput } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  cancelOrder,
  fetchAllOrders,
  fetchAnyOrder,
  setOrderStatus,
  type OrdersFilter,
} from '../../api/admin';
import { useSession } from '../../auth/session';
import { visitorKey } from '../listing-detail/useListing';
import { ORDERS } from '../orders/cache';
import { orderKey, useOrderStep } from '../orders/useOrders';

/** Everybody's orders, newest first. */
export function useAllOrders(filter: OrdersFilter) {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [ORDERS, visitorKey(state), 'admin', filter.paymentStatus, filter.statuses],
    queryFn: ({ pageParam }) => withToken((token) => fetchAllOrders(token, filter, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  return { query, orders: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

export function useAnyOrder(id: string) {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: orderKey(id, visitorKey(state), 'admin'),
    queryFn: () => withToken((token) => fetchAnyOrder(token, id)),
  });
}

const TEXTS = {
  changed: { funds_released: 'Peníze už byly uvolněny prodejci, objednávku nelze zrušit v aplikaci.' },
  failed: { payment_provider_error: 'Stripe teď neodpovídá, zkuste to znovu.' },
} as const;

export function useAdminOrderActions(id: string) {
  const { busy, run } = useOrderStep(id, 'admin', TEXTS);
  return {
    busy,
    setStatus: (input: SetOrderStatusInput) =>
      run({ request: ['status', input], send: (token, key) => setOrderStatus(token, id, key, input) }),
    cancel: (input: CancelOrderInput) =>
      run({ request: ['cancel', input], send: (token, key) => cancelOrder(token, id, key, input) }),
  };
}
