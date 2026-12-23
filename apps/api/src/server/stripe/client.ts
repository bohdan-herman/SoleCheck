import type { CancelReason } from '@solecheck/contracts';
import { czkToStripeAmount } from '@solecheck/domain';
import Stripe from 'stripe';
import { z } from 'zod';
import { ApiError } from '../security/errors.ts';
import { log } from '../security/log.ts';

/** Stripe is asked while somebody waits: a hanging answer is a failure. */
const TIMEOUT_MS = 8_000;
const MAX_RETRIES = 1;

/** The only currency there is (`payments_currency_ck`), as Stripe writes it. */
export const STRIPE_CURRENCY = 'czk';

/** `sk_live` is refused already by `readConfig`, for the whole Worker. */
const SecretKey = z.string().regex(/^[rs]k_test_\w+$/);

/** What we need to know about a PaymentIntent. */
export type Intent = {
  id: string;
  status: Stripe.PaymentIntent.Status;
  /** In hellers, as Stripe has it. */
  amount: number;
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

export function toIntent(intent: Stripe.PaymentIntent): Intent {
  return {
    id: intent.id,
    status: intent.status,
    amount: intent.amount,
    currency: intent.currency,
    paymentId: intent.metadata.payment_id ?? null,
    cancelReason: reasonFromStripe(intent.cancellation_reason),
  };
}

function withSecret(intent: Stripe.PaymentIntent): Intent & { clientSecret: string } {
  if (intent.client_secret === null) throw new PaymentProviderError('no_client_secret', false);
  return { ...toIntent(intent), clientSecret: intent.client_secret };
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
  };
}
