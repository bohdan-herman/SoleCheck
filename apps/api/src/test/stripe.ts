import Stripe from 'stripe';
import { vi } from 'vitest';
import { TEST_BINDINGS } from '../../vitest.shared.ts';
import { callApi } from './api.ts';

/**
 * Stripe in memory: what the Worker asks of `api.stripe.com`, answered the way
 * the real one does, including idempotency keys and refusals to cancel. The
 * product code has no such mode; only `fetch` is replaced, and only in tests.
 */
export type FakeIntent = {
  id: string;
  object: 'payment_intent';
  amount: number;
  amount_received: number;
  currency: string;
  status: string;
  client_secret: string;
  cancellation_reason: string | null;
  metadata: Record<string, string>;
  livemode: boolean;
};
export type FakeRefund = {
  id: string;
  object: 'refund';
  payment_intent: string;
  amount: number;
  status: string;
  metadata: Record<string, string>;
  failure_reason: string | null;
};
export type StripeCall = {
  method: string;
  path: string;
  query: URLSearchParams;
  body: URLSearchParams;
  idempotencyKey: string | null;
};
type Failure = { status: number; code?: string } | 'offline';

const API = 'https://api.stripe.com';
const CANCELABLE = ['requires_payment_method', 'requires_confirmation', 'requires_action'];

const errorResponse = (status: number, code: string) =>
  Response.json({ error: { type: 'invalid_request_error', code, message: 'secret detail' } }, { status });

export class FakeStripe {
  readonly intents = new Map<string, FakeIntent>();
  readonly refunds: FakeRefund[] = [];
  /** How the bank takes the next refunds; `failed` is money that has not left. */
  refundStatus = 'succeeded';
  /** A code with which Stripe refuses the next refunds, and repeats it to the same key. */
  refundRefusal: string | null = null;
  readonly calls: StripeCall[] = [];
  readonly #answers = new Map<string, { status: number; body: unknown }>();
  /** Returns a failure for the requests that should not work, before Stripe does anything about them. */
  failure: (call: StripeCall) => Failure | null = () => null;
  /** Runs after Stripe has done its work and before the Worker learns about it. */
  afterwards: (call: StripeCall) => Promise<void> | void = () => undefined;

  /** The intent of one of our payments. */
  of(paymentId: string): FakeIntent {
    const intent = [...this.intents.values()].find(({ metadata }) => metadata.payment_id === paymentId);
    if (!intent) throw new Error('this payment has no intent');
    return intent;
  }

  /** The intents of the refunds, in the order in which they were made. */
  get refunded(): string[] {
    return this.refunds.map((refund) => refund.payment_intent);
  }

  /** What has gone back of a payment until now, in hellers. */
  amountRefunded(intentId: string): number {
    return this.refunds
      .filter(({ payment_intent, status }) => payment_intent === intentId && status !== 'failed')
      .reduce((sum, { amount }) => sum + amount, 0);
  }

  /** What the buyer does on their phone, or the bank after that. */
  move(paymentId: string, status: string): FakeIntent {
    const intent = this.of(paymentId);
    intent.status = status;
    if (status === 'succeeded') intent.amount_received = intent.amount;
    return intent;
  }

  /** Stripe keeps idempotency keys for a day or so. */
  forgetKeys(): void {
    this.#answers.clear();
  }

  count(method: string, path: RegExp): number {
    return this.calls.filter((call) => call.method === method && path.test(call.path)).length;
  }

  #create(call: StripeCall): FakeIntent {
    const id = `pi_${crypto.randomUUID().replaceAll('-', '')}`;
    const intent: FakeIntent = {
      id,
      object: 'payment_intent',
      amount: Number(call.body.get('amount')),
      amount_received: 0,
      currency: call.body.get('currency') ?? '',
      status: 'requires_payment_method',
      client_secret: `${id}_secret_test`,
      cancellation_reason: null,
      metadata: { payment_id: call.body.get('metadata[payment_id]') ?? '' },
      livemode: false,
    };
    this.intents.set(id, intent);
    return intent;
  }

  #cancel(intent: FakeIntent, call: StripeCall): Response {
    if (!CANCELABLE.includes(intent.status)) return errorResponse(400, 'payment_intent_unexpected_state');
    intent.status = 'canceled';
    intent.cancellation_reason = call.body.get('cancellation_reason');
    return Response.json(intent);
  }

  #refund(call: StripeCall): Response {
    const intent = this.intents.get(call.body.get('payment_intent') ?? '');
    if (intent?.status !== 'succeeded') return errorResponse(400, 'charge_not_refundable');
    if (this.refundRefusal !== null) return errorResponse(400, this.refundRefusal);
    const left = intent.amount_received - this.amountRefunded(intent.id);
    if (left === 0) return errorResponse(400, 'charge_already_refunded');
    const amount = Number(call.body.get('amount') ?? left);
    if (amount > left) return errorResponse(400, 'amount_too_large');
    const metadata = ['order_id', 'attempt'].flatMap((name) => {
      const value = call.body.get(`metadata[${name}]`);
      return value === null ? [] : [[name, value] as const];
    });
    const refund: FakeRefund = {
      id: `re_${crypto.randomUUID().replaceAll('-', '')}`,
      object: 'refund',
      payment_intent: intent.id,
      amount,
      status: this.refundStatus,
      metadata: Object.fromEntries(metadata),
      failure_reason: null,
    };
    this.refunds.push(refund);
    return Response.json(refund);
  }

  #listRefunds({ query, path }: StripeCall): Response {
    const data = this.refunds.filter((refund) => refund.payment_intent === query.get('payment_intent'));
    return Response.json({ object: 'list', data: data.toReversed(), has_more: false, url: path });
  }

  #answer(call: StripeCall): Response {
    if (call.path === '/v1/refunds') {
      return call.method === 'GET' ? this.#listRefunds(call) : this.#refund(call);
    }
    const [, id = '', action] = /^\/v1\/payment_intents(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(call.path) ?? [];
    if (call.method === 'POST' && id === '') return Response.json(this.#create(call));
    const intent = this.intents.get(id);
    if (!intent) return errorResponse(404, 'resource_missing');
    return action === 'cancel' ? this.#cancel(intent, call) : Response.json(intent);
  }

  async handle(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const call: StripeCall = {
      method: request.method,
      path: pathname,
      query: searchParams,
      body: new URLSearchParams(await request.text()),
      idempotencyKey: request.headers.get('idempotency-key'),
    };
    this.calls.push(call);
    const failure = this.failure(call);
    if (failure === 'offline') throw new TypeError('network failure');
    if (failure) return errorResponse(failure.status, failure.code ?? 'api_error');
    const key = call.idempotencyKey === null ? null : `${call.path} ${call.idempotencyKey}`;
    const known = key === null ? undefined : this.#answers.get(key);
    const response =
      known === undefined ? this.#answer(call) : Response.json(known.body, { status: known.status });
    if (key !== null) {
      this.#answers.set(key, { status: response.status, body: await response.clone().json() });
    }
    await this.afterwards(call);
    return response;
  }
}

/** Requests to Stripe go to `FakeStripe` until `vi.restoreAllMocks()`; all others stay as they are. */
export function mockStripe(): FakeStripe {
  const stripe = new FakeStripe();
  const realFetch = globalThis.fetch.bind(globalThis);
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    return url.startsWith(`${API}/`) ? stripe.handle(new Request(input, init)) : realFetch(input, init);
  });
  return stripe;
}

type EventOptions = { id?: string; livemode?: boolean };

/** An event about an object as it is now, the way Stripe writes it. */
export function stripeEvent(
  type: string,
  object: object,
  { id, livemode = false }: EventOptions = {},
): string {
  return JSON.stringify({
    id: id ?? `evt_${crypto.randomUUID().replaceAll('-', '')}`,
    object: 'event',
    type,
    livemode,
    data: { object },
  });
}

type Signing = { secret?: string; timestamp?: number };

export function signatureOf(payload: string, { secret, timestamp }: Signing = {}): Promise<string> {
  return Stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: secret ?? TEST_BINDINGS.STRIPE_WEBHOOK_SECRET,
    timestamp: timestamp ?? Math.floor(Date.now() / 1000),
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
}

/** A delivery to our webhook; signed properly unless `signature` says otherwise. */
export async function deliverEvent(payload: string, signature?: string | null): Promise<Response> {
  const header = signature === undefined ? await signatureOf(payload) : signature;
  return callApi('/api/v1/webhooks/stripe', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(header === null ? {} : { 'stripe-signature': header }),
    },
    body: payload,
  });
}
