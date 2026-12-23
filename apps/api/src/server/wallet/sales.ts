import { salePaidLines } from '@solecheck/domain';
import type { Tx } from '../db/request-context.ts';
import { postAll } from './post.ts';

type SoldOrder = { id: string; sellerId: string; totalCzk: number; feeCzk: number };

/**
 * The money of paid orders waits in `seller_pending` of their sellers (architecture.md § 8.2). All orders of a
 * payment in one call, in the transaction that marks them as paid.
 */
export async function postSales(tx: Tx, orders: readonly SoldOrder[]): Promise<void> {
  const written = await postAll(
    tx,
    orders.map((order) => ({
      kind: 'sale_paid',
      idempotencyKey: `sale_paid:${order.id}`,
      orderId: order.id,
      lines: salePaidLines(order),
    })),
  );
  // Only an order that was not paid gets here: an entry that is there already means the books and the orders disagree.
  if (written.length !== orders.length) throw new Error('a sale is in the ledger before its order was paid');
}
