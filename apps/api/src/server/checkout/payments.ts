import type { Payment } from '@solecheck/contracts';
import type { AppPrismaClient } from '../db/client.ts';
import { withRequestContext, type UserActor } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { PaymentProviderError } from '../stripe/client.ts';
import { cancelPayment } from './cancel.ts';
import { toPayment, WITH_ORDER_IDS } from './dto.ts';
import { settleIntent, type PaymentDeps } from './settle.ts';

/** The webhook normally comes sooner; after that Stripe is asked (architecture.md § 7.2). */
const TRUST_STATUS_MS = 10_000;

/** Only the buyer's own payment, for an administrator as well: anybody else's is not there. */
async function readOwn(prisma: AppPrismaClient, buyer: UserActor, paymentId: string) {
  const payment = await withRequestContext(prisma, buyer, (tx) =>
    tx.payment.findFirst({ where: { id: paymentId, buyerId: buyer.userId }, include: WITH_ORDER_IDS }),
  );
  if (!payment) throw new ApiError(404, 'not_found');
  return payment;
}

/** Asks Stripe about a payment that should have moved on by now. */
async function reconcile(deps: () => PaymentDeps, intentId: string): Promise<void> {
  try {
    const payments = deps();
    await settleIntent(payments, await payments.stripe.retrieveIntent(intentId));
  } catch (error) {
    // Already in the log. What we know is still true, and the app asks again in a moment.
    if (!(error instanceof PaymentProviderError)) throw error;
  }
}

/**
 * `GET /payments/{id}`: the app polls it after the PaymentSheet, so it must
 * not wait for a late webhook. With `verify` a fresh status is no answer: the
 * sheet has failed, and only Stripe knows whether the card was charged.
 */
export async function getPayment(
  prisma: AppPrismaClient,
  deps: () => PaymentDeps,
  buyer: UserActor,
  { id, verify }: { id: string; verify: boolean },
): Promise<Payment> {
  const payment = await readOwn(prisma, buyer, id);
  const { status, stripePaymentIntentId, updatedAt } = payment;
  const isUnfinished = status === 'requires_payment' || status === 'processing';
  const isTrusted = !verify && Date.now() - updatedAt.getTime() < TRUST_STATUS_MS;
  if (!isUnfinished || isTrusted || stripePaymentIntentId === null) return toPayment(payment);
  await reconcile(deps, stripePaymentIntentId);
  return toPayment(await readOwn(prisma, buyer, id));
}

/** `POST /payments/{id}/cancel`: the buyer gives up, and the pairs go back on sale at once. */
export async function cancelOwnPayment(deps: PaymentDeps, buyer: UserActor, id: string): Promise<Payment> {
  await readOwn(deps.prisma, buyer, id);
  const status = await cancelPayment(deps, id, 'buyer_cancelled');
  if (status === 'requires_payment') throw new PaymentProviderError('not_canceled', false);
  if (status !== 'canceled') throw new ApiError(409, 'invalid_state');
  return toPayment(await readOwn(deps.prisma, buyer, id));
}
