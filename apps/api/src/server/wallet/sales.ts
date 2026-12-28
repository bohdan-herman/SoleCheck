import { salePaidLines, saleRefundedLines, saleReleasedLines } from '@solecheck/domain';
import type { Tx } from '../db/request-context.ts';
import { post, postAll } from './post.ts';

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

const GONE = 'the money of an order has gone somewhere already';

/**
 * A delivered order: its money is the seller's to use. In the transaction of
 * the delivery, or later when `WALLET_HOLD_DAYS` holds it. That an order is
 * released only once, and never also refunded, is up to a unique index too.
 */
export async function postRelease(tx: Tx, order: SoldOrder): Promise<void> {
  const isWritten = await post(tx, {
    kind: 'sale_released',
    idempotencyKey: `sale_released:${order.id}`,
    orderId: order.id,
    lines: saleReleasedLines(order),
  });
  if (!isWritten) throw new Error(GONE);
}

/** A cancelled order: `sale_paid` the other way round, in the transaction that cancels it. */
export async function postRefund(tx: Tx, order: SoldOrder, adminId: string): Promise<void> {
  const isWritten = await post(tx, {
    kind: 'sale_refunded',
    idempotencyKey: `sale_refunded:${order.id}`,
    orderId: order.id,
    createdBy: adminId,
    lines: saleRefundedLines(order),
  });
  if (!isWritten) throw new Error(GONE);
}
