import type { QueryClient } from '@tanstack/react-query';
import { MY_LISTINGS } from '../sell/useSelling';
import { walletChanged } from '../wallet/cache';

export const ORDERS = 'orders';
export const ORDER = 'order';

/**
 * An order has moved: it may be in another list now, and its pairs may have
 * been sold or have come back to the catalogue. All of it is asked for again,
 * what is on screen right away.
 */
export function ordersChanged(client: QueryClient): void {
  // The money of a sale moves with it.
  walletChanged(client);
  for (const key of [ORDERS, ORDER, MY_LISTINGS, 'listing', 'listings', 'badges']) {
    void client.invalidateQueries({ queryKey: [key] });
  }
}
