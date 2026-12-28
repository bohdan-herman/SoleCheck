import { ApiErrorBody, CheckoutConflict, CheckoutInput } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../config.ts';
import { reserve, type CheckoutDeps } from '../server/checkout/reserve.ts';
import { withRequestContext, withSystemContext } from '../server/db/request-context.ts';
import { createStripeGateway } from '../server/stripe/client.ts';
import { apiJson } from '../test/auth.ts';
import { startChat } from '../test/chat.ts';
import { bought, buy, holdPair, RECIPIENT, runOut, SHIPPING, stateOf } from '../test/checkout.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing, createUser } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { mockStripe, type FakeStripe } from '../test/stripe.ts';

/** plan.md M5.2: a pair is sold once, and only the server decides for how much. */
const prisma = testPrisma(4);
let stripe: FakeStripe;
let buyer: Person;
let rival: Person;
let tom: string;
let eva: string;

beforeAll(async () => {
  const sellers = await Promise.all([createUser(prisma), createUser(prisma)]);
  [tom, eva] = [sellers[0].id, sellers[1].id];
});
beforeEach(async () => {
  // Their own budgets of RL_CHECKOUT in every test.
  [buyer, rival] = await Promise.all([signedIn(prisma), signedIn(prisma)]);
  stripe = mockStripe();
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

const pairOf = async (sellerId: string, priceCzk = 2_500) =>
  (await createActiveListing(prisma, sellerId, { priceCzk })).listing.id;
const listing = (id: string) =>
  withSystemContext(prisma, (tx) => tx.listing.findUniqueOrThrow({ where: { id } }));
const paymentsOf = (buyerId: string) =>
  withSystemContext(prisma, (tx) =>
    tx.payment.findMany({ where: { buyerId }, orderBy: { createdAt: 'asc' } }),
  );

async function refusal(res: Response) {
  const { error } = ApiErrorBody.parse(await res.json());
  return { status: res.status, code: error.code, details: error.details };
}
const UNAVAILABLE = { status: 409, code: 'listing_unavailable' };

const deps = (): CheckoutDeps => ({
  prisma,
  stripe: createStripeGateway(env),
  config: readConfig(env),
  defer: () => undefined,
  onChange: () => undefined,
});
/** The Worker reserves the pairs and goes down before it has asked Stripe for anything. */
const crashAfterReserving = (key: string, listingIds: string[]) =>
  reserve(deps(), {
    buyerId: buyer.id,
    key,
    input: CheckoutInput.parse({ listingIds, shipping: SHIPPING, recipient: RECIPIENT }),
  });

describe('POST /checkout', () => {
  it('reserves the pairs, creates an order per seller and one card payment in hellers', async () => {
    const [a, b, c] = [await pairOf(tom, 5_890), await pairOf(eva, 1_250), await pairOf(tom, 1_200)];
    const {
      payment,
      orders,
      stripe: sheet,
    } = await bought(buyer.token, [a, b, c], {
      expectedTotalCzk: 8_540,
    });

    expect(payment).toMatchObject({ amountCzk: 8_540, status: 'requires_payment' });
    const minutes = (Date.parse(payment.expiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(19);
    expect(minutes).toBeLessThanOrEqual(20.1);
    expect(payment.orderIds).toEqual(orders.map(({ id }) => id));

    expect(
      orders.map(({ seller, itemsCzk, shippingCzk, feeCzk, totalCzk }) => [
        seller.id,
        itemsCzk,
        shippingCzk,
        feeCzk,
        totalCzk,
      ]),
    ).toEqual([
      [tom, 7_090, 100, 0, 7_190],
      [eva, 1_250, 100, 0, 1_350],
    ]);
    const [first, second] = orders;
    expect(first?.items.map((item) => [item.listingId, item.priceCzk]).sort()).toEqual(
      [
        [a, 5_890],
        [c, 1_200],
      ].sort(),
    );
    for (const order of orders) {
      expect(order).toMatchObject({
        status: 'new',
        paymentStatus: 'pending',
        myRole: 'buyer',
        shippingMethod: 'zasilkovna',
        shippingPointId: '12345',
        shippingAddress: SHIPPING.pointLabel,
        recipient: RECIPIENT,
      });
      expect(order.number).toBeGreaterThanOrEqual(10_001);
      expect(order.displayNumber).toBe(`SC-${order.number}`);
    }
    expect(first?.number).not.toBe(second?.number);

    const intent = stripe.of(payment.id);
    expect(sheet).toEqual({
      paymentIntentClientSecret: intent.client_secret,
      merchantDisplayName: 'SoleCheck',
    });
    const [create] = stripe.calls;
    expect(create?.idempotencyKey).toBe(payment.id);
    expect(Object.fromEntries(create?.body ?? [])).toEqual({
      amount: '854000',
      currency: 'czk',
      'allowed_payment_method_types[0]': 'card',
      'metadata[payment_id]': payment.id,
    });

    const { listings, payment: row } = await stateOf(prisma, payment.id);
    expect(row.stripePaymentIntentId).toBe(intent.id);
    for (const pair of listings) {
      expect(pair).toMatchObject({ status: 'active', reservedPaymentId: payment.id });
      expect(pair.reservedUntil).toEqual(row.expiresAt);
    }
  });

  it('knows the conversation of the buyer about the pair', async () => {
    const chat = await startChat(prisma);
    const { orders } = await bought(chat.buyer.token, [chat.listingId]);
    expect(orders[0]?.items[0]?.conversationId).toBe(chat.id);
  });

  it('accepts a point typed in by hand', async () => {
    const id = await pairOf(tom);
    const shipping = { method: 'ppl' as const, pointId: null, pointLabel: ' Parcelshop Brno, Česká 5 ' };
    const { orders } = await bought(buyer.token, [id], { shipping });
    expect(orders[0]).toMatchObject({
      shippingMethod: 'ppl',
      shippingPointId: null,
      shippingAddress: 'Parcelshop Brno, Česká 5',
    });
  });

  it('keeps no personal data and no client secret with the idempotency key', async () => {
    const key = crypto.randomUUID();
    const { payment } = await bought(buyer.token, [await pairOf(tom)], { key });
    const row = await withSystemContext(prisma, (tx) =>
      tx.idempotencyKey.findUniqueOrThrow({ where: { userId_key: { userId: buyer.id, key } } }),
    );
    expect(row.responseBody).toEqual({ paymentId: payment.id });
  });

  it('writes neither the secret nor the recipient into the log', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, level).mockImplementation((line: unknown) => void lines.push(String(line)));
    }
    const id = await pairOf(tom);
    await bought(buyer.token, [id]);
    stripe.failure = () => ({ status: 500 });
    await buy(rival.token, [await pairOf(tom)]);
    const text = lines.join('\n');
    expect(text).toContain('stripe_error');
    for (const secret of [
      '_secret_',
      'secret detail',
      RECIPIENT.name,
      RECIPIENT.phone,
      RECIPIENT.email,
      'Evropská',
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('who may buy what', () => {
  it('needs a session, a confirmed e-mail and an idempotency key', async () => {
    const id = await pairOf(tom);
    expect((await apiJson('/checkout', { listingIds: [id] })).status).toBe(401);
    const unverified = await signedIn(prisma, { emailVerified: false });
    expect(await refusal(await buy(unverified.token, [id]))).toMatchObject({
      status: 403,
      code: 'email_not_verified',
    });
    expect(await refusal(await buy(buyer.token, [id], { key: 'once' }))).toMatchObject({
      status: 400,
      code: 'validation_failed',
    });
    expect(stripe.calls).toEqual([]);
  });

  it.each([
    ['no pairs', { listingIds: [] }],
    ['delivery to an address', { shipping: { method: 'dhl', pointLabel: 'Domů, Praha 1' } }],
    ['a point without a name', { shipping: { method: 'ppl', pointLabel: 'x' } }],
    ['control characters', { shipping: { method: 'ppl', pointLabel: 'Praha\u0000 Evropská' } }],
    ['a phone without a prefix', { recipient: { ...RECIPIENT, phone: '777123456' } }],
    ['a missing recipient', { recipient: undefined }],
    ['a price of its own', { amountCzk: 1 }],
    ['a fee of its own', { feeCzk: 0 }],
    ['a fraction', { expectedTotalCzk: 2_600.5 }],
  ])('refuses %s', async (_name, change) => {
    const id = crypto.randomUUID();
    const res = await buy(buyer.token, [id], change as Partial<CheckoutInput>);
    expect(await refusal(res)).toMatchObject({ status: 400, code: 'validation_failed' });
  });

  it('refuses a cart with anything unavailable as a whole, and says what', async () => {
    const [ok, reserved, own] = [await pairOf(tom), await pairOf(tom), await pairOf(buyer.id)];
    await holdPair(prisma, reserved, rival.id);
    const first = await refusal(await buy(buyer.token, [ok, reserved]));
    expect(first).toMatchObject(UNAVAILABLE);
    const details = CheckoutConflict.parse(first.details);
    expect(details.listingIds).toEqual([reserved]);
    expect(details.paymentId).toBeUndefined();
    expect(details.quote).toMatchObject({
      totalCzk: 2_600,
      unavailable: [{ listingId: reserved, reason: 'reserved' }],
    });

    expect(await refusal(await buy(buyer.token, [ok, own]))).toMatchObject({
      status: 409,
      code: 'own_listing',
      details: { listingIds: [own] },
    });
    expect((await listing(ok)).reservedPaymentId).toBeNull();
    expect(await paymentsOf(buyer.id)).toEqual([]);
    expect(stripe.calls).toEqual([]);
  });

  it('stops when the total is not the one the buyer has seen', async () => {
    const id = await pairOf(tom, 3_000);
    const result = await refusal(await buy(buyer.token, [id], { expectedTotalCzk: 2_600 }));
    expect(result).toMatchObject({ ...UNAVAILABLE, details: { listingIds: [], quote: { totalCzk: 3_100 } } });
    expect((await listing(id)).reservedPaymentId).toBeNull();
  });

  it('takes exactly what Stripe can, and refuses a crown more before anything happens', async () => {
    // The pairs stay in the shared database, where the facets test needs its own 499 999 Kč to be the highest price.
    const dear = await pairOf(tom, 499_998);
    // With 100 Kč for shipping: 999 999 Kč, and 1 000 000 Kč.
    const [fits, exceeds] = [await pairOf(tom, 499_901), await pairOf(tom, 499_902)];
    const earlier = await bought(buyer.token, [dear]);
    const before = stripe.calls.length;
    const res = await buy(buyer.token, [dear, exceeds]);
    expect(await refusal(res)).toMatchObject({ status: 409, code: 'payment_too_large' });
    expect(stripe.calls.length).toBe(before);
    expect((await listing(exceeds)).reservedPaymentId).toBeNull();
    // Not even the earlier attempt has made way.
    expect((await paymentsOf(buyer.id)).map(({ id, status }) => [id, status])).toEqual([
      [earlier.payment.id, 'requires_payment'],
    ]);

    expect((await bought(rival.token, [fits, await pairOf(tom, 499_998)])).payment.amountCzk).toBe(999_999);
  });

  it('hides an unpaid order from its seller, also under RLS', async () => {
    const seller = await signedIn(prisma);
    const { payment } = await bought(buyer.token, [await pairOf(seller.id)]);
    const seen = (userId: string) =>
      withRequestContext(prisma, { kind: 'user', userId, role: 'customer' }, async (tx) => [
        await tx.payment.count({ where: { id: payment.id } }),
        await tx.order.count({ where: { paymentId: payment.id } }),
        await tx.orderItem.count({ where: { order: { paymentId: payment.id } } }),
      ]);
    expect(await seen(seller.id)).toEqual([0, 0, 0]);
    expect(await seen(rival.id)).toEqual([0, 0, 0]);
    expect(await seen(buyer.id)).toEqual([1, 1, 1]);
  });

  it('lets only the system write payments and orders', async () => {
    const { payment, orders } = await bought(buyer.token, [await pairOf(tom)]);
    const asBuyer = { kind: 'user', userId: buyer.id, role: 'customer' } as const;
    const id = orders[0]?.id ?? '';
    const paid = withRequestContext(prisma, asBuyer, (tx) =>
      tx.order.update({ where: { id }, data: { paymentStatus: 'paid' } }),
    );
    await expect(paid).rejects.toThrow(/up to the system/);
    const changed = await withRequestContext(prisma, asBuyer, (tx) =>
      tx.payment.updateMany({ where: { id: payment.id }, data: { status: 'succeeded' } }),
    );
    expect(changed.count).toBe(0);
    const cheaper = withSystemContext(prisma, (tx) =>
      tx.order.update({ where: { id }, data: { itemsCzk: 1, totalCzk: 101 } }),
    );
    await expect(cheaper).rejects.toThrow(/do not change/);
    const backwards = withSystemContext(prisma, (tx) =>
      tx.order.update({ where: { id }, data: { status: 'delivered' } }),
    );
    await expect(backwards).rejects.toThrow(/is not allowed/);
  });
});

describe('several checkouts at once', () => {
  it('sells one pair to exactly one of 20 buyers', async () => {
    const id = await pairOf(tom);
    const buyers = await Promise.all(Array.from({ length: 20 }, () => signedIn(prisma)));
    const answers = await Promise.all(buyers.map(({ token }) => buy(token, [id])));
    expect(answers.map(({ status }) => status).sort()).toEqual([201, ...Array<number>(19).fill(409)]);
    const losers = await Promise.all(answers.filter(({ status }) => status === 409).map(refusal));
    for (const loser of losers)
      expect(loser).toMatchObject({ ...UNAVAILABLE, details: { listingIds: [id] } });
    expect(stripe.intents.size).toBe(1);
  });

  it('does not deadlock on overlapping carts in opposite orders, and leaves no half of one', async () => {
    const ids = await Promise.all(Array.from({ length: 4 }, () => pairOf(tom)));
    const buyers = await Promise.all(Array.from({ length: 6 }, () => signedIn(prisma)));
    const answers = await Promise.all(
      buyers.map(({ token }, i) => buy(token, i % 2 === 0 ? ids : ids.toReversed())),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    const holders = await Promise.all(ids.map(async (id) => (await listing(id)).reservedPaymentId));
    expect(new Set(holders).size).toBe(1);
  });

  it('gives every order a number of its own', async () => {
    const ids = await Promise.all(Array.from({ length: 6 }, () => pairOf(tom)));
    const sessions = await Promise.all(ids.map((id, i) => bought((i % 2 ? buyer : rival).token, [id])));
    expect(new Set(sessions.map(({ orders }) => orders[0]?.number)).size).toBe(6);
  });
});

describe('the same request again', () => {
  it('gets the same payment, also when both come at once', async () => {
    const key = crypto.randomUUID();
    const id = await pairOf(tom);
    const [one, two] = await Promise.all([
      bought(buyer.token, [id], { key }),
      bought(buyer.token, [id], { key }),
    ]);
    expect(two).toEqual(one);
    expect(await bought(buyer.token, [id], { key })).toEqual(one);
    expect(await paymentsOf(buyer.id)).toHaveLength(1);
    expect(stripe.intents.size).toBe(1);
  });

  it('is refused with another body, and has nothing to do with another buyer', async () => {
    const key = crypto.randomUUID();
    const [a, b] = [await pairOf(tom), await pairOf(tom)];
    const mine = await bought(buyer.token, [a], { key });
    expect(await refusal(await buy(buyer.token, [b], { key }))).toMatchObject({
      status: 422,
      code: 'idempotency_mismatch',
    });
    expect((await bought(rival.token, [b], { key })).payment.id).not.toBe(mine.payment.id);
  });

  it('finishes what was cut off before Stripe was asked', async () => {
    const key = crypto.randomUUID();
    const id = await pairOf(tom);
    const paymentId = await crashAfterReserving(key, [id]);
    expect(stripe.calls).toEqual([]);
    const { payment, stripe: sheet } = await bought(buyer.token, [id], { key });
    expect(payment.id).toBe(paymentId);
    expect(sheet.paymentIntentClientSecret).toBe(stripe.of(paymentId).client_secret);
  });

  it('finishes what was cut off before the intent was remembered, without a second one', async () => {
    const key = crypto.randomUUID();
    const id = await pairOf(tom);
    const paymentId = await crashAfterReserving(key, [id]);
    const lost = await createStripeGateway(env).createIntent({ id: paymentId, amountCzk: 2_600 });
    const { stripe: sheet } = await bought(buyer.token, [id], { key });
    expect(sheet.paymentIntentClientSecret).toBe(lost.clientSecret);
    expect(stripe.intents.size).toBe(1);
    expect((await stateOf(prisma, paymentId)).payment.stripePaymentIntentId).toBe(lost.id);
  });

  it('does not start a payment whose time is up', async () => {
    const key = crypto.randomUUID();
    const id = await pairOf(tom);
    const paymentId = await crashAfterReserving(key, [id]);
    await runOut(prisma, paymentId);
    expect((await refusal(await buy(buyer.token, [id], { key }))).status).toBe(502);
    expect(stripe.calls).toEqual([]);
    expect((await stateOf(prisma, paymentId)).orders[0]).toMatchObject({
      status: 'cancelled',
      cancelReason: 'payment_expired',
    });
  });
});

describe('when Stripe does not work', () => {
  it.each([
    ['is down', { status: 503 }],
    ['cannot be reached', 'offline'],
    ['refuses', { status: 400, code: 'amount_too_large' }],
  ] as const)('answers 502 and puts the pairs back on sale when it %s', async (_name, failure) => {
    stripe.failure = () => failure;
    const id = await pairOf(tom);
    const key = crypto.randomUUID();
    const result = await refusal(await buy(buyer.token, [id], { key }));
    expect(result).toMatchObject({ status: 502, code: 'payment_provider_error' });
    const [payment] = await paymentsOf(buyer.id);
    const { orders, listings } = await stateOf(prisma, payment?.id ?? '');
    expect(payment?.status).toBe('canceled');
    expect(orders[0]).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'pending',
      cancelReason: 'payment_failed',
    });
    expect(listings[0]).toMatchObject({ status: 'active', reservedPaymentId: null, reservedUntil: null });

    stripe.failure = () => null;
    // The old key has had its answer; a new decision of the buyer has a new one.
    expect((await buy(buyer.token, [id], { key })).status).toBe(502);
    expect((await buy(buyer.token, [id])).status).toBe(201);
  });

  it('cancels an intent that was made after its payment had been given up', async () => {
    const id = await pairOf(tom);
    stripe.afterwards = async ({ method, path }) => {
      if (method !== 'POST' || path !== '/v1/payment_intents') return;
      stripe.afterwards = () => undefined;
      await buy(buyer.token, [id]);
    };
    expect((await buy(buyer.token, [id])).status).toBe(502);
    const [first, second] = await paymentsOf(buyer.id);
    expect([first?.status, second?.status]).toEqual(['canceled', 'requires_payment']);
    expect(stripe.of(first?.id ?? '').status).toBe('canceled');
    expect((await listing(id)).reservedPaymentId).toBe(second?.id);
  });

  it('breaks nothing but the checkout without a key, and everything with a live one', async () => {
    const id = await pairOf(tom);
    const before = env.STRIPE_SECRET_KEY;
    try {
      env.STRIPE_SECRET_KEY = '';
      expect(await refusal(await buy(buyer.token, [id]))).toMatchObject({
        status: 502,
        code: 'payment_provider_error',
      });
      expect(await paymentsOf(buyer.id)).toEqual([]);
      expect((await apiJson('/checkout/quote', { listingIds: [id] })).status).toBe(200);
      for (const live of ['sk_live_1', ' rk_live_1']) {
        env.STRIPE_SECRET_KEY = live;
        expect((await apiJson('/config')).status).toBe(500);
        expect(() => readConfig(env)).toThrow(/^invalid runtime configuration: STRIPE_SECRET_KEY$/);
      }
    } finally {
      env.STRIPE_SECRET_KEY = before;
    }
  });
});

describe("the buyer's own unfinished checkout", () => {
  it('makes way for a new one, at Stripe and in the database', async () => {
    const id = await pairOf(tom);
    const old = await bought(buyer.token, [id]);
    const fresh = await bought(buyer.token, [id]);
    expect(fresh.payment.id).not.toBe(old.payment.id);
    expect(stripe.of(old.payment.id)).toMatchObject({
      status: 'canceled',
      cancellation_reason: 'requested_by_customer',
    });
    const { payment, orders } = await stateOf(prisma, old.payment.id);
    expect(payment.status).toBe('canceled');
    expect(orders[0]).toMatchObject({ status: 'cancelled', cancelReason: 'buyer_cancelled' });
    expect((await listing(id)).reservedPaymentId).toBe(fresh.payment.id);
  });

  it('is given up whole when only some of its pairs are bought again', async () => {
    const [a, b] = [await pairOf(tom), await pairOf(eva)];
    const old = await bought(buyer.token, [a, b]);
    await bought(buyer.token, [a]);
    expect((await stateOf(prisma, old.payment.id)).payment.status).toBe('canceled');
    expect((await listing(b)).reservedPaymentId).toBeNull();
  });

  it.each([
    ['processing', 'processing', 'active'],
    ['succeeded', 'succeeded', 'sold'],
  ])('leads to its result when Stripe says %s', async (status, paymentStatus, listingStatus) => {
    const id = await pairOf(tom);
    const old = await bought(buyer.token, [id]);
    stripe.move(old.payment.id, status);
    const result = await refusal(await buy(buyer.token, [id]));
    expect(result).toMatchObject(UNAVAILABLE);
    expect(CheckoutConflict.parse(result.details)).toMatchObject({
      listingIds: [id],
      paymentId: old.payment.id,
    });
    // Ours has followed Stripe without waiting for the webhook.
    const after = await stateOf(prisma, old.payment.id);
    expect(after.payment.status).toBe(paymentStatus);
    expect(after.listings[0]?.status).toBe(listingStatus);
    expect(stripe.intents.size).toBe(1);
  });

  it('stays as it is while Stripe cannot say whether it is paid', async () => {
    const id = await pairOf(tom);
    const old = await bought(buyer.token, [id]);
    stripe.failure = () => 'offline';
    expect((await buy(buyer.token, [id])).status).toBe(502);
    expect((await listing(id)).reservedPaymentId).toBe(old.payment.id);
    expect((await stateOf(prisma, old.payment.id)).payment.status).toBe('requires_payment');
  });

  it('leaves one live payment behind however many are started at once', async () => {
    const id = await pairOf(tom);
    await Promise.all(Array.from({ length: 5 }, () => buy(buyer.token, [id])));
    const live = (await paymentsOf(buyer.id)).filter(({ status }) => status === 'requires_payment');
    expect(live).toHaveLength(1);
    expect((await listing(id)).reservedPaymentId).toBe(live[0]?.id);
    const payable = [...stripe.intents.values()].filter(({ status }) => status !== 'canceled');
    expect(payable.map(({ metadata }) => metadata.payment_id)).toEqual([live[0]?.id]);
  });
});

describe('a reservation that has run out', () => {
  it('goes to the next buyer without any Cron, and can no longer be paid', async () => {
    const [id, other] = [await pairOf(tom), await pairOf(eva)];
    const old = await bought(rival.token, [id, other]);
    expect(await refusal(await buy(buyer.token, [id]))).toMatchObject(UNAVAILABLE);
    await runOut(prisma, old.payment.id);
    const fresh = await bought(buyer.token, [id]);
    await vi.waitFor(async () => {
      expect((await stateOf(prisma, old.payment.id)).payment.status).toBe('canceled');
    });
    expect(stripe.of(old.payment.id)).toMatchObject({ status: 'canceled', cancellation_reason: 'abandoned' });
    expect((await stateOf(prisma, old.payment.id)).orders[0]?.cancelReason).toBe('payment_expired');
    expect((await listing(id)).reservedPaymentId).toBe(fresh.payment.id);
    expect((await listing(other)).reservedPaymentId).toBeNull();
  });
});

describe('a reserved pair', () => {
  it('stays as it is for its seller until the reservation ends', async () => {
    const seller = await signedIn(prisma);
    const id = await pairOf(seller.id);
    const { payment } = await bought(buyer.token, [id]);
    const path = `/listings/${id}`;
    const { token } = seller;
    const attempts = () =>
      Promise.all([
        apiJson(`${path}/withdraw`, undefined, { token, method: 'POST' }),
        apiJson(`${path}/reopen`, undefined, { token, method: 'POST' }),
        apiJson(path, { priceCzk: 9_000 }, { token, method: 'PATCH' }),
        apiJson(path, { description: 'Jiný popis' }, { token, method: 'PATCH' }),
        apiJson(path, undefined, { token, method: 'DELETE' }),
        apiJson(`${path}/photos/side`, undefined, { token, method: 'DELETE' }),
      ]);
    const codes = await Promise.all((await attempts()).map(refusal));
    expect(codes.map(({ status, code }) => `${status} ${code}`)).toEqual([
      '409 reserved',
      '409 reserved',
      '409 reserved',
      '409 reserved',
      '409 invalid_state',
      '409 invalid_state',
    ]);
    expect(await listing(id)).toMatchObject({
      status: 'active',
      priceCzk: 2_500,
      reservedPaymentId: payment.id,
    });
  });

  it('forgets a reservation that has run out as soon as the seller changes the price or withdraws', async () => {
    const seller = await signedIn(prisma);
    for (const change of [
      (id: string) =>
        apiJson(`/listings/${id}`, { priceCzk: 9_000 }, { token: seller.token, method: 'PATCH' }),
      (id: string) => apiJson(`/listings/${id}/withdraw`, undefined, { token: seller.token, method: 'POST' }),
    ]) {
      const id = await pairOf(seller.id);
      const { payment } = await bought(buyer.token, [id]);
      await runOut(prisma, payment.id);
      expect((await change(id)).status).toBe(200);
      expect(await listing(id)).toMatchObject({ reservedPaymentId: null, reservedUntil: null });
    }
  });
});
