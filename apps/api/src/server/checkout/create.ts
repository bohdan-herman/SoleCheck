import type { CheckoutSession } from '@solecheck/contracts';
import { withSystemContext } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { cancelPayment } from './cancel.ts';
import { readOrders, toPayment, WITH_ORDER_IDS } from './dto.ts';
import { reserve, type CheckoutDeps, type CheckoutRequest } from './reserve.ts';
import type { PaymentDeps } from './settle.ts';
import { endUnpaid } from './unpaid.ts';

type Unpaid = { id: string; amountCzk: number };

/** Remembers the PaymentIntent, unless the payment has been canceled while Stripe was making it. */
async function rememberIntent({ prisma }: PaymentDeps, id: string, intentId: string): Promise<boolean> {
  const { count } = await withSystemContext(prisma, (tx) =>
    tx.payment.updateMany({
      where: {
        id,
        status: 'requires_payment',
        OR: [{ stripePaymentIntentId: null }, { stripePaymentIntentId: intentId }],
      },
      data: { stripePaymentIntentId: intentId },
    }),
  );
  return count === 1;
}

/** Outside of any transaction: Stripe may take seconds, and others wait for the pairs. */
async function startIntent(deps: PaymentDeps, payment: Unpaid): Promise<string> {
  const { prisma, stripe } = deps;
  let intent;
  try {
    intent = await stripe.createIntent(payment);
  } catch (error) {
    // Nobody has the secret of an intent that may have been made after all, so nobody can pay it. A parallel
    // request with the same key may have been luckier: then the payment has its intent and goes on.
    await withSystemContext(prisma, (tx) =>
      endUnpaid(tx, payment.id, 'payment_failed', { onlyWithoutIntent: true }),
    );
    throw error;
  }
  if (await rememberIntent(deps, payment.id, intent.id)) return intent.clientSecret;
  await stripe.cancelIntent(intent.id, 'payment_failed');
  throw new ApiError(502, 'payment_provider_error');
}

/**
 * The client secret of the payment. The first request makes the PaymentIntent;
 * one repeated with the same key finds it, or finishes what was cut off after
 * the pairs had been reserved.
 */
async function clientSecretOf(deps: PaymentDeps, paymentId: string): Promise<string> {
  const payment = await withSystemContext(deps.prisma, (tx) =>
    tx.payment.findUniqueOrThrow({ where: { id: paymentId } }),
  );
  const { stripePaymentIntentId, status, expiresAt } = payment;
  if (stripePaymentIntentId !== null) {
    return (await deps.stripe.retrieveIntent(stripePaymentIntentId)).clientSecret;
  }
  // It has ended without ever reaching Stripe, or its time is up: nothing here can be paid.
  if (status !== 'requires_payment') throw new ApiError(502, 'payment_provider_error');
  if (expiresAt <= new Date()) {
    await cancelPayment(deps, paymentId, 'payment_expired');
    throw new ApiError(502, 'payment_provider_error');
  }
  return startIntent(deps, payment);
}

/** `POST /checkout`: reserves the pairs, creates the orders and the PaymentIntent (architecture.md § 7.2). */
export async function createCheckout(deps: CheckoutDeps, request: CheckoutRequest): Promise<CheckoutSession> {
  const paymentId = await reserve(deps, request);
  const paymentIntentClientSecret = await clientSecretOf(deps, paymentId);
  const viewer = { userId: request.buyerId, publicApiUrl: deps.config.PUBLIC_API_URL };
  return withSystemContext(deps.prisma, async (tx) => ({
    payment: toPayment(
      await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: WITH_ORDER_IDS }),
    ),
    orders: await readOrders(tx, { paymentId }, viewer),
    stripe: { paymentIntentClientSecret, merchantDisplayName: 'SoleCheck' as const },
  }));
}
