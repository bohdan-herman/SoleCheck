import type { CancelReason, PaymentIntentStatus } from '@solecheck/contracts';
import { withSystemContext } from '../db/request-context.ts';
import { settleIntent, type PaymentDeps } from './settle.ts';
import { endUnpaid } from './unpaid.ts';

/**
 * Cancels an unpaid payment, at Stripe first: while it can be paid there, its
 * pairs must stay reserved. When Stripe refuses, because the payment is paid
 * or being processed, ours follows it instead. Returns how the payment is
 * afterwards.
 */
export async function cancelPayment(
  deps: PaymentDeps,
  paymentId: string,
  reason: CancelReason,
): Promise<PaymentIntentStatus> {
  const { prisma, stripe, onChange } = deps;
  const read = () =>
    withSystemContext(prisma, (tx) => tx.payment.findUniqueOrThrow({ where: { id: paymentId } }));
  const withoutIntent = await withSystemContext(prisma, (tx) =>
    endUnpaid(tx, paymentId, reason, { onlyWithoutIntent: true }),
  );
  if (withoutIntent) {
    onChange({ paymentId, outcome: 'canceled' });
    return 'canceled';
  }
  const { status, stripePaymentIntentId } = await read();
  const isUnfinished = status === 'requires_payment' || status === 'processing';
  if (!isUnfinished || stripePaymentIntentId === null) return status;
  await settleIntent(deps, await stripe.cancelIntent(stripePaymentIntentId, reason));
  return (await read()).status;
}
