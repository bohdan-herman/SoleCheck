import {
  CheckoutQuote,
  CheckoutSession,
  Payment,
  PublicConfig,
  type CheckoutInput,
  type QuoteInput,
} from '@solecheck/contracts';
import { requestJson } from './client';

/** From the cart to a payment (docs/api.yaml: checkout, payments). A guest has a cart too. */
export function fetchQuote(token: string | null, listingIds: string[]): Promise<CheckoutQuote> {
  const body: QuoteInput = { listingIds };
  return requestJson('/checkout/quote', CheckoutQuote, { method: 'POST', token, body });
}

export function fetchPublicConfig(): Promise<PublicConfig> {
  return requestJson('/config', PublicConfig);
}

/** The server waits for Stripe, up to twice; giving up sooner would leave its answer unheard. */
const CHECKOUT_TIMEOUT_MS = 30_000;

export function createCheckout(token: string, key: string, body: CheckoutInput): Promise<CheckoutSession> {
  return requestJson('/checkout', CheckoutSession, {
    method: 'POST',
    token,
    body,
    headers: { 'idempotency-key': key },
    timeoutMs: CHECKOUT_TIMEOUT_MS,
  });
}

export function fetchPayment(token: string, paymentId: string): Promise<Payment> {
  return requestJson(`/payments/${paymentId}`, Payment, { token });
}

/** `GET /payments/{id}` that always asks Stripe, also in the first seconds of a payment. */
export function verifyPayment(token: string, paymentId: string): Promise<Payment> {
  return requestJson(`/payments/${paymentId}?verify=true`, Payment, {
    token,
    timeoutMs: CHECKOUT_TIMEOUT_MS,
  });
}

export function cancelPayment(token: string, paymentId: string): Promise<Payment> {
  return requestJson(`/payments/${paymentId}/cancel`, Payment, {
    method: 'POST',
    token,
    timeoutMs: CHECKOUT_TIMEOUT_MS,
  });
}
