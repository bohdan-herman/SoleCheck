import { Payment } from '@solecheck/contracts';
import { createScheduledController } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../index.ts';
import { withSystemContext, type Tx } from '../server/db/request-context.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf } from '../test/chat.ts';
import { bought, buy, runOut, stateOf } from '../test/checkout.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { deliverEvent, mockStripe, stripeEvent, type FakeStripe } from '../test/stripe.ts';

/** plan.md M5.4: a payment is what Stripe says it is, even when no webhook ever comes. */
const prisma = testPrisma(4);
const system = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);
let stripe: FakeStripe;
let buyer: Person;
let stranger: Person;
let seller: Person;
let admin: Person;

beforeAll(async () => {
  [seller, stranger, admin] = await Promise.all([
    signedIn(prisma),
    signedIn(prisma),
    signedIn(prisma, { role: 'admin' }),
  ]);
});
beforeEach(async () => {
  buyer = await signedIn(prisma);
  stripe = mockStripe();
});
afterEach(async () => {
  vi.restoreAllMocks();
  // Cron sees the payments of every test: what is left unfinished must not get in the way of the next one.
  await system((tx) =>
    tx.payment.updateMany({
      where: { status: { in: ['requires_payment', 'processing'] }, buyerId: buyer.id },
      data: { status: 'canceled' },
    }),
  );
});
afterAll(() => prisma.$disconnect());

const pair = async (priceCzk = 2_500) =>
  (await createActiveListing(prisma, seller.id, { priceCzk })).listing.id;

/** A payment of two pairs, made long enough ago for Stripe to be asked. */
async function waiting(minutesAgo = 1): Promise<string> {
  const { payment } = await bought(buyer.token, [await pair(), await pair()]);
  await age(payment.id, minutesAgo);
  return payment.id;
}
const age = (id: string, minutes: number) =>
  system((tx) =>
    tx.payment.update({ where: { id }, data: { updatedAt: new Date(Date.now() - minutes * 60_000) } }),
  );
const get = (id: string, person = buyer) => apiJson(`/payments/${id}`, undefined, { token: person.token });
const cancel = (id: string, person = buyer) =>
  apiJson(`/payments/${id}/cancel`, undefined, { token: person.token, method: 'POST' });
const read = async (id: string) => Payment.parse(await bodyOf(await get(id), 'get', '/payments/{paymentId}'));
const runCron = () => worker.scheduled(createScheduledController({ cron: '*/5 * * * *' }), env);
const salesOf = (paymentId: string) =>
  system((tx) => tx.ledgerTransaction.count({ where: { kind: 'sale_paid', order: { paymentId } } }));
async function summary(id: string) {
  const { payment, orders, listings } = await stateOf(prisma, id);
  return {
    payment: payment.status,
    orders: [...new Set(orders.map((o) => `${o.status}/${o.paymentStatus}/${o.cancelReason}`))],
    listings: [...new Set(listings.map((l) => `${l.status}/${l.reservedPaymentId === id}`))],
  };
}
const SOLD = { payment: 'succeeded', orders: ['new/paid/null'], listings: ['sold/false'] };
const WAITING = { payment: 'requires_payment', orders: ['new/pending/null'], listings: ['active/true'] };
const endedAs = (reason: string) => ({
  payment: 'canceled',
  orders: [`cancelled/pending/${reason}`],
  listings: ['active/false'],
});

describe('who sees a payment', () => {
  it('is only its buyer: everybody else gets 404, an administrator and the seller too', async () => {
    const id = await waiting();
    expect((await read(id)).id).toBe(id);
    for (const person of [stranger, seller, admin]) {
      expect((await get(id, person)).status).toBe(404);
      expect((await cancel(id, person)).status).toBe(404);
    }
    for (const missing of [crypto.randomUUID(), 'nonsense']) expect((await get(missing)).status).toBe(404);
    expect((await apiJson(`/payments/${id}`)).status).toBe(401);
    expect((await apiJson(`/payments/${id}/cancel`, undefined, { method: 'POST' })).status).toBe(401);
    expect(await summary(id)).toEqual(WAITING);
  });

  it('gets no secret of Stripe', async () => {
    const id = await waiting();
    expect(await (await get(id)).text()).not.toMatch(/pi_|secret/);
  });
});

describe('GET /payments/{id}', () => {
  it('does not bother Stripe in the first ten seconds, nor after the end', async () => {
    const { payment } = await bought(buyer.token, [await pair()]);
    stripe.move(payment.id, 'succeeded');
    const before = stripe.calls.length;
    expect((await read(payment.id)).status).toBe('requires_payment');
    expect(stripe.calls.length).toBe(before);

    await age(payment.id, 1);
    expect((await read(payment.id)).status).toBe('succeeded');
    const after = stripe.calls.length;
    await age(payment.id, 1);
    await read(payment.id);
    expect(stripe.calls.length).toBe(after);
  });

  it('asks Stripe at once when told to verify', async () => {
    const { payment } = await bought(buyer.token, [await pair()]);
    const verify = (query: string) =>
      apiJson(`/payments/${payment.id}?verify=${query}`, undefined, { token: buyer.token });
    stripe.move(payment.id, 'succeeded');
    expect(Payment.parse(await (await verify('false')).json()).status).toBe('requires_payment');
    const res = await verify('true');
    expect(Payment.parse(await bodyOf(res, 'get', '/payments/{paymentId}')).status).toBe('succeeded');
    expect(await summary(payment.id)).toEqual(SOLD);
    expect((await verify('nonsense')).status).toBe(400);
  });

  it.each([
    ['succeeded', SOLD],
    ['processing', { payment: 'processing', orders: ['new/pending/null'], listings: ['active/true'] }],
    ['canceled', endedAs('payment_failed')],
    ['requires_action', WAITING],
  ])('follows Stripe without a webhook when it says %s', async (status, expected) => {
    const id = await waiting();
    stripe.move(id, status);
    expect((await read(id)).status).toBe(expected.payment);
    expect(await summary(id)).toEqual(expected);
  });

  it('answers with what we know while Stripe is down', async () => {
    const id = await waiting();
    stripe.move(id, 'succeeded');
    stripe.failure = () => 'offline';
    expect((await read(id)).status).toBe('requires_payment');
  });

  it('sells once when the webhook and several devices find out together', async () => {
    const id = await waiting();
    stripe.move(id, 'succeeded');
    const event = stripeEvent('payment_intent.succeeded', stripe.of(id));
    const [webhook, ...reads] = await Promise.all([deliverEvent(event), get(id), get(id), get(id)]);
    expect(webhook.status).toBe(200);
    expect(reads.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(await summary(id)).toEqual(SOLD);
    expect(await salesOf(id)).toBe(1);
  });

  it('gives the money back when the pairs are gone', async () => {
    const id = await waiting();
    const lost = (await stateOf(prisma, id)).listings[0]?.id ?? '';
    await runOut(prisma, id);
    stripe.move(id, 'processing');
    await bought(stranger.token, [lost]);
    stripe.move(id, 'succeeded');
    await age(id, 1);
    expect((await read(id)).status).toBe('refunded');
    expect(stripe.refunded).toHaveLength(1);
    expect(await salesOf(id)).toBe(0);
  });
});

describe('POST /payments/{id}/cancel', () => {
  it('frees the pairs at once, for good and as often as it is asked', async () => {
    const id = await waiting();
    const res = await cancel(id);
    const body = Payment.parse(await bodyOf(res, 'post', '/payments/{paymentId}/cancel'));
    expect(body.status).toBe('canceled');
    expect(await summary(id)).toEqual(endedAs('buyer_cancelled'));
    expect(stripe.of(id)).toMatchObject({
      status: 'canceled',
      cancellation_reason: 'requested_by_customer',
    });
    expect((await cancel(id)).status).toBe(200);
    expect(stripe.count('POST', /\/cancel$/)).toBe(1);
    const { listings } = await stateOf(prisma, id);
    expect(
      (
        await buy(
          stranger.token,
          listings.map((l) => l.id),
        )
      ).status,
    ).toBe(201);
  });

  it.each([
    ['succeeded', SOLD],
    ['processing', { payment: 'processing', orders: ['new/pending/null'], listings: ['active/true'] }],
  ])('is refused when Stripe says %s, and ours follows it', async (status, expected) => {
    const id = await waiting();
    stripe.move(id, status);
    const res = await cancel(id);
    expect(res.status).toBe(409);
    expect(await bodyOf(res, 'post', '/payments/{paymentId}/cancel', 409)).toMatchObject({
      error: { code: 'invalid_state' },
    });
    expect(await summary(id)).toEqual(expected);
  });

  it('changes nothing while Stripe is down', async () => {
    const id = await waiting();
    stripe.failure = () => 'offline';
    const res = await cancel(id);
    expect(res.status).toBe(502);
    await bodyOf(res, 'post', '/payments/{paymentId}/cancel', 502);
    expect(await summary(id)).toEqual(WAITING);
  });

  it('ends one way when it meets the payment itself', async () => {
    for (let round = 0; round < 5; round += 1) {
      const id = await waiting();
      stripe.move(id, 'succeeded');
      const event = stripeEvent('payment_intent.succeeded', stripe.of(id));
      const [cancelled, webhook] = await Promise.all([cancel(id), deliverEvent(event)]);
      expect([cancelled.status, webhook.status]).toEqual([409, 200]);
      expect(await summary(id)).toEqual(SOLD);
      expect(await salesOf(id)).toBe(1);
    }
  });

  it('works for a payment that never got to Stripe', async () => {
    const id = await waiting();
    await system((tx) => tx.payment.update({ where: { id }, data: { stripePaymentIntentId: null } }));
    expect((await cancel(id)).status).toBe(200);
    expect(await summary(id)).toEqual(endedAs('buyer_cancelled'));
    expect(stripe.count('POST', /\/cancel$/)).toBe(0);
  });
});

describe('Cron', () => {
  // Payments that earlier tests have left behind are unknown to the Stripe of this one.
  beforeEach(() =>
    system((tx) =>
      tx.payment.updateMany({
        where: { status: { in: ['requires_payment', 'processing'] }, expiresAt: { lt: new Date() } },
        data: { status: 'canceled' },
      }),
    ),
  );

  it('ends what has run out, and leaves alone what has not', async () => {
    const [old, orphan, current] = [await waiting(), await waiting(), await waiting()];
    await Promise.all([runOut(prisma, old), runOut(prisma, orphan)]);
    // The Worker died before the payment got to Stripe.
    await system((tx) => tx.payment.update({ where: { id: orphan }, data: { stripePaymentIntentId: null } }));
    await runCron();
    expect(await summary(old)).toEqual(endedAs('payment_expired'));
    expect(await summary(orphan)).toEqual(endedAs('payment_expired'));
    expect(await summary(current)).toEqual(WAITING);
    expect(stripe.of(old)).toMatchObject({ status: 'canceled', cancellation_reason: 'abandoned' });
  });

  it('sells what was paid at the last moment', async () => {
    const id = await waiting();
    await runOut(prisma, id);
    stripe.move(id, 'succeeded');
    await runCron();
    await runCron();
    expect(await summary(id)).toEqual(SOLD);
    expect(await salesOf(id)).toBe(1);
  });

  it('keeps the pairs for as long as the bank needs, then follows its decision', async () => {
    const id = await waiting();
    stripe.move(id, 'processing');
    await cancel(id);
    await runOut(prisma, id);
    await runCron();
    const { payment, listings } = await stateOf(prisma, id);
    expect(payment.status).toBe('processing');
    for (const { reservedUntil } of listings) expect(reservedUntil?.getTime()).toBeGreaterThan(Date.now());

    // The bank has said no, and the time of the buyer is over.
    stripe.move(id, 'requires_payment_method');
    await runCron();
    expect(await summary(id)).toEqual(endedAs('payment_expired'));
  });

  it('gets to the others when one fails, and stops when Stripe is down', async () => {
    const [broken, fine] = [await waiting(), await waiting()];
    await runOut(prisma, broken);
    await runOut(prisma, fine);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cancels = () => stripe.count('POST', /\/cancel$/);
    stripe.failure = () => 'offline';
    await runCron();
    // One payment, asked about twice by the client of Stripe.
    expect(cancels()).toBe(2);
    expect(errors.mock.calls.join('\n')).toContain('payment_expiry_failed');

    const lost = stripe.of(broken).id;
    stripe.failure = ({ path }) => (path.includes(lost) ? { status: 404, code: 'resource_missing' } : null);
    await runCron();
    expect(await summary(broken)).toMatchObject({ payment: 'requires_payment' });
    expect(await summary(fine)).toEqual(endedAs('payment_expired'));
  });

  it('is not needed for the pairs to be free: they are as soon as the time is up', async () => {
    const id = await waiting();
    await runOut(prisma, id);
    const { listings } = await stateOf(prisma, id);
    const next = await bought(
      stranger.token,
      listings.map((l) => l.id),
    );
    // And whoever was late still cannot pay.
    await vi.waitFor(() => {
      expect(stripe.of(id).status).toBe('canceled');
    });
    expect((await stateOf(prisma, next.payment.id)).payment.status).toBe('requires_payment');
  });
});
