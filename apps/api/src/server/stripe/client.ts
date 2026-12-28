import type { CancelReason } from '@solecheck/contracts';
import { czkToStripeAmount } from '@solecheck/domain';
import Stripe from 'stripe';
import { z } from 'zod';
import { ApiError } from '../security/errors.ts';
import { log } from '../security/log.ts';

/** Stripe is asked while somebody waits: a hanging answer is a failure. */
const TIMEOUT_MS = 8_000;
const MAX_RETRIES = 1;
/** The library waits half a second before its first retry, whatever Stripe says. */
const RETRY_DELAY_MS = 500;
/** A refund of an order is at most two requests: the list of refunds and a new one. */
export const REFUND_ORDER_MAX_MS = 2 * (TIMEOUT_MS * (1 + MAX_RETRIES) + RETRY_DELAY_MS * MAX_RETRIES);

/** The only currency there is (`payments_currency_ck`), as Stripe writes it. */
export const STRIPE_CURRENCY = 'czk';

/** `sk_live` is refused already by `readConfig`, for the whole Worker. */
const SecretKey = z.string().regex(/^[rs]k_test_\w+$/);

/** What we need to know about a PaymentIntent, from an answer or from an event. */
const PaymentIntent = z.object({
  id: z.string().min(1),
  status: z.string(),
  amount: z.number().int(),
  amount_received: z.number().int(),
  currency: z.string(),
  metadata: z.object({ payment_id: z.string().optional() }),
  cancellation_reason: z.string().nullable(),
  client_secret: z.string().nullable(),
});

export type Intent = {
  id: string;
  /** `requires_…` while the buyer can pay, then `processing`, `succeeded` or `canceled`. */
  status: string;
  /** In hellers, as Stripe has it. */
  amount: number;
  amountReceived: number;
  currency: string;
  /** `payments.id`, which we gave it; only a hint, never trusted alone. */
  paymentId: string | null;
  cancelReason: CancelReason;
};

export type StripeGateway = {
  /** Always the same PaymentIntent for the same payment, however many times it is asked for. */
  createIntent(payment: { id: string; amountCzk: number }): Promise<Intent & { clientSecret: string }>;
  retrieveIntent(id: string): Promise<Intent & { clientSecret: string }>;
  /** The intent as it is afterwards: Stripe does not cancel one that is paid or being processed. */
  cancelIntent(id: string, reason: CancelReason): Promise<Intent>;
  /** Gives back all of it, once: also when asked again, or when it has been given back before. */
  refundIntent(id: string, paymentId: string): Promise<void>;
  /**
   * Gives back the part of a payment that belongs to one order, once. The code
   * of a refusal when Stripe has clearly not done it, null when it has. Throws
   * when that is not known: the refund may have been made.
   */
  refundOrder(refund: OrderRefund): Promise<string | null>;
};

export type OrderRefund = {
  intentId: string;
  orderId: string;
  amountCzk: number;
  /** After a refusal the next attempt needs a new number: the same key would only repeat the refusal. */
  attempt: number;
  /** Look first whether an earlier request has not succeeded after all. */
  isRepeated: boolean;
};

/**
 * Stripe did not do what it was asked to. An answer 502 for a request of the
 * app; whoever works without one decides on its own. Carries only the class
 * and the code: messages of Stripe may quote the request.
 */
export class PaymentProviderError extends ApiError {
  constructor(
    readonly providerCode: string,
    /** No usable answer at all, or a server error: it may be worth asking again later. */
    readonly isOutage: boolean,
  ) {
    super(502, 'payment_provider_error');
  }
}

function isErrorCode(error: unknown, code: string): boolean {
  return error instanceof Stripe.errors.StripeError && error.code === code;
}

function toProviderError(error: unknown): PaymentProviderError {
  const { StripeError, StripeConnectionError, StripeAPIError, StripeRateLimitError } = Stripe.errors;
  if (!(error instanceof StripeError)) return new PaymentProviderError('unknown', true);
  const isOutage =
    error instanceof StripeConnectionError ||
    error instanceof StripeAPIError ||
    error instanceof StripeRateLimitError;
  return new PaymentProviderError(error.code ?? error.type, isOutage);
}

/**
 * What Stripe says no to; with anything else it is not certain that nothing
 * has happened. A refused key of ours is not a refusal either: it is checked
 * before the idempotency key, so it says nothing about a request that was sent
 * before it and got lost.
 */
function isRefusal(error: unknown): boolean {
  const { StripeInvalidRequestError, StripeCardError } = Stripe.errors;
  return error instanceof StripeInvalidRequestError || error instanceof StripeCardError;
}

/** Money that has not left, or has come back to us. */
const hasFailed = ({ status }: Stripe.Refund) => status === 'failed' || status === 'canceled';

const REASON_FOR_STRIPE: Partial<Record<CancelReason, Stripe.PaymentIntentCancelParams.CancellationReason>> =
  {
    buyer_cancelled: 'requested_by_customer',
    payment_expired: 'abandoned',
  };

/** The reason comes back with the webhook, which may be faster than our own transaction. */
function reasonFromStripe(reason: string | null): CancelReason {
  if (reason === 'requested_by_customer') return 'buyer_cancelled';
  return reason === 'abandoned' ? 'payment_expired' : 'payment_failed';
}

/** Throws when Stripe has sent something else than a PaymentIntent. */
export function toIntent(value: unknown): Intent {
  const intent = PaymentIntent.parse(value);
  return {
    id: intent.id,
    status: intent.status,
    amount: intent.amount,
    amountReceived: intent.amount_received,
    currency: intent.currency,
    paymentId: intent.metadata.payment_id ?? null,
    cancelReason: reasonFromStripe(intent.cancellation_reason),
  };
}

function withSecret(value: unknown): Intent & { clientSecret: string } {
  const clientSecret = PaymentIntent.parse(value).client_secret;
  if (clientSecret === null) throw new PaymentProviderError('no_client_secret', false);
  return { ...toIntent(value), clientSecret };
}

export function createStripeGateway(env: object): StripeGateway {
  const key = SecretKey.safeParse('STRIPE_SECRET_KEY' in env ? env.STRIPE_SECRET_KEY : undefined);
  if (!key.success) {
    log('error', { event: 'stripe_not_configured' });
    throw new PaymentProviderError('not_configured', true);
  }
  const stripe = new Stripe(key.data, {
    httpClient: Stripe.createFetchHttpClient((input, init) => fetch(input, init)),
    timeout: TIMEOUT_MS,
    maxNetworkRetries: MAX_RETRIES,
    telemetry: false,
  });

  async function ask<T>(operation: string, request: () => Promise<T>): Promise<T> {
    try {
      return await request();
    } catch (error) {
      const failure = error instanceof PaymentProviderError ? error : toProviderError(error);
      log('error', { event: 'stripe_error', reason: operation, errorCode: failure.providerCode });
      throw failure;
    }
  }

  /** The refund this order has already had; one that failed counts only for the attempt that has made it. */
  async function findRefund({ intentId, orderId, attempt }: OrderRefund): Promise<Stripe.Refund | null> {
    let failed: Stripe.Refund | null = null;
    for await (const refund of stripe.refunds.list({ payment_intent: intentId, limit: 100 })) {
      if (refund.metadata?.order_id !== orderId) continue;
      if (!hasFailed(refund)) return refund;
      if (refund.metadata.attempt === String(attempt)) failed = refund;
    }
    return failed;
  }

  async function createRefund(request: OrderRefund): Promise<Stripe.Refund | string> {
    const { intentId, orderId, amountCzk, attempt } = request;
    try {
      return await stripe.refunds.create(
        {
          payment_intent: intentId,
          amount: czkToStripeAmount(amountCzk),
          metadata: { order_id: orderId, attempt: String(attempt) },
        },
        { idempotencyKey: attempt === 1 ? `refund:${orderId}` : `refund:${orderId}:${attempt}` },
      );
    } catch (error) {
      if (!isRefusal(error)) throw error;
      return toProviderError(error).providerCode;
    }
  }

  return {
    createIntent: ({ id, amountCzk }) =>
      ask('create', async () =>
        withSecret(
          await stripe.paymentIntents.create(
            {
              amount: czkToStripeAmount(amountCzk),
              currency: STRIPE_CURRENCY,
              // Only cards. Until API version 2026-09-30 this was `payment_method_types`, which is refused now.
              allowed_payment_method_types: ['card'],
              metadata: { payment_id: id },
            },
            { idempotencyKey: id },
          ),
        ),
      ),
    retrieveIntent: (id) => ask('retrieve', async () => withSecret(await stripe.paymentIntents.retrieve(id))),
    cancelIntent: (id, reason) =>
      ask('cancel', async () => {
        try {
          const cancellation = REASON_FOR_STRIPE[reason];
          return toIntent(
            await stripe.paymentIntents.cancel(
              id,
              cancellation === undefined ? {} : { cancellation_reason: cancellation },
            ),
          );
        } catch (error) {
          // Paid, being processed or canceled before: what counts is how it is now.
          if (!isErrorCode(error, 'payment_intent_unexpected_state')) throw error;
          return toIntent(await stripe.paymentIntents.retrieve(id));
        }
      }),
    refundIntent: (id, paymentId) =>
      ask('refund', async () => {
        try {
          const refund = await stripe.refunds.create(
            { payment_intent: id },
            { idempotencyKey: `refund:${paymentId}` },
          );
          if (hasFailed(refund)) throw new PaymentProviderError(`refund_${refund.status}`, false);
        } catch (error) {
          if (!isErrorCode(error, 'charge_already_refunded')) throw error;
        }
      }),
    refundOrder: (request) =>
      ask('refund_order', async () => {
        const known = request.isRepeated ? await findRefund(request) : null;
        const refund = known ?? (await createRefund(request));
        if (typeof refund === 'string') return refund;
        return hasFailed(refund) ? `refund_${refund.status}` : null;
      }),
  };
}
