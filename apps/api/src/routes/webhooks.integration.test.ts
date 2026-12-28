import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_JSON_BODY_BYTES, MAX_WEBHOOK_BODY_BYTES } from '../app.ts';
import { withRequestContext, withSystemContext, type Tx } from '../server/db/request-context.ts';
import { composeNotice } from '../server/notify/compose.ts';
import { NotificationJob } from '../server/notify/job.ts';
import { LogRedactedMailer, type MailMessage } from '../server/notify/mailer.ts';
import { apiJson } from '../test/auth.ts';
import { bought, RECIPIENT, runOut, stateOf } from '../test/checkout.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { connect, eventually } from '../test/sockets.ts';
import { deliverEvent, mockStripe, signatureOf, stripeEvent, type FakeStripe } from '../test/stripe.ts';

/** plan.md M5.3: money arrives once, whatever Stripe sends, however often and in whatever order. */
const prisma = testPrisma(4);
const system = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);
let stripe: FakeStripe;
let buyer: Person;
let rival: Person;
let tom: Person;
let eva: Person;
let jobs: NotificationJob[];
let mails: MailMessage[];

beforeAll(async () => {
  [tom, eva] = await Promise.all([signedIn(prisma), signedIn(prisma)]);
});
beforeEach(async () => {
  [buyer, rival] = await Promise.all([signedIn(prisma), signedIn(prisma)]);
  stripe = mockStripe();
  jobs = [];
  mails = [];
  vi.spyOn(env.NOTIFY_QUEUE, 'send').mockImplementation((job) => {
    jobs.push(NotificationJob.parse(job));
    return Promise.resolve({ metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } } });
  });
  vi.spyOn(LogRedactedMailer.prototype, 'send').mockImplementation((mail) => {
    mails.push(mail);
    return Promise.resolve('sent');
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

const pairOf = async (seller: Person, priceCzk = 2_500) =>
  (await createActiveListing(prisma, seller.id, { priceCzk })).listing.id;

/** The buyer has a payment for these pairs and Stripe has moved it to `status`. */
async function paymentIn(status: string, listingIds: string[], person = buyer): Promise<string> {
  const { payment } = await bought(person.token, listingIds);
  stripe.move(payment.id, status);
  return payment.id;
}
const eventFor = (paymentId: string, type: string, change: object = {}, id?: string) =>
  stripeEvent(
    `payment_intent.${type}`,
    { ...stripe.of(paymentId), ...change },
    id === undefined ? {} : { id },
  );
const send = async (payload: string) => (await deliverEvent(payload)).status;

const eventRow = (payload: string) => {
  const { id } = JSON.parse(payload) as { id: string };
  return system((tx) => tx.stripeEvent.findUnique({ where: { id } }));
};
/** The ledger of a payment: `kind account amount`, and the sum of everything. */
async function ledgerOf(paymentId: string): Promise<string[]> {
  const entries = await system((tx) =>
    tx.ledgerEntry.findMany({
      where: { transaction: { order: { paymentId } } },
      include: { transaction: true, account: true },
    }),
  );
  expect(entries.reduce((sum, { amountCzk }) => sum + amountCzk, 0n)).toBe(0n);
  return entries
    .map(({ transaction, account, amountCzk }) => `${transaction.kind} ${account.kind} ${amountCzk}`)
    .sort();
}
const pendingOf = async (seller: Person) => {
  const account = await system((tx) =>
    tx.ledgerAccount.findFirst({ where: { ownerId: seller.id, kind: 'seller_pending' } }),
  );
  return account?.balanceCzk ?? 0n;
};

describe('the door', () => {
  it('answers 400 without a word to anything Stripe has not signed', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    const payload = eventFor(id, 'succeeded');
    const old = Math.floor(Date.now() / 1000) - 3_600;
    for (const signature of [
      null,
      '',
      'nonsense',
      await signatureOf(payload, { secret: 'whsec_somebody_else' }),
      await signatureOf(payload, { timestamp: old }),
      await signatureOf(`${payload} `),
    ]) {
      const res = await deliverEvent(payload, signature);
      expect(res.status).toBe(400);
      expect(await res.text()).toBe('');
    }
    expect(await eventRow(payload)).toBeNull();
    expect((await stateOf(prisma, id)).payment.status).toBe('requires_payment');
  });

  it('lets through an event over the limit of JSON bodies, but not everything', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    const large = eventFor(id, 'succeeded', { description: 'x'.repeat(MAX_JSON_BODY_BYTES) });
    expect(await send(large)).toBe(200);
    expect((await stateOf(prisma, id)).payment.status).toBe('succeeded');
    const huge = eventFor(id, 'succeeded', { description: 'x'.repeat(MAX_WEBHOOK_BODY_BYTES) });
    expect(await send(huge)).toBe(413);
  });

  it('has no CORS headers, and asks for no session', async () => {
    const res = await deliverEvent(stripeEvent('customer.created', { id: 'cus_1' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('ignores live mode and types nobody has asked for', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    const live = stripeEvent('payment_intent.succeeded', stripe.of(id), { livemode: true });
    const other = stripeEvent('payment_intent.created', stripe.of(id));
    expect([await send(live), await send(other)]).toEqual([200, 200]);
    expect([await eventRow(live), await eventRow(other)]).toEqual([null, null]);
    expect((await stateOf(prisma, id)).payment.status).toBe('requires_payment');
  });
});

describe('a paid payment', () => {
  it('sells every pair and gives every seller their money, waiting', async () => {
    const [a, b, c] = [await pairOf(tom, 5_890), await pairOf(eva, 1_250), await pairOf(tom, 1_200)];
    const before = [await pendingOf(tom), await pendingOf(eva)] as const;
    const id = await paymentIn('succeeded', [a, b, c]);
    const payload = eventFor(id, 'succeeded');
    expect(await send(payload)).toBe(200);

    const { payment, orders, listings } = await stateOf(prisma, id);
    expect(payment.status).toBe('succeeded');
    for (const order of orders) {
      expect(order).toMatchObject({ status: 'new', paymentStatus: 'paid', cancelReason: null });
      expect(order.paidAt).not.toBeNull();
    }
    const orderOf = new Map(
      orders.flatMap(({ id: orderId, items }) => items.map((i) => [i.listingId, orderId])),
    );
    expect(listings).toHaveLength(3);
    for (const listing of listings) {
      expect(listing).toMatchObject({
        status: 'sold',
        soldOrderId: orderOf.get(listing.id),
        reservedPaymentId: null,
        reservedUntil: null,
      });
    }
    expect(await ledgerOf(id)).toEqual([
      'sale_paid external_stripe -1350',
      'sale_paid external_stripe -7190',
      'sale_paid seller_pending 1350',
      'sale_paid seller_pending 7190',
    ]);
    expect(await pendingOf(tom)).toBe(before[0] + 7_190n);
    expect(await pendingOf(eva)).toBe(before[1] + 1_350n);
    expect(await eventRow(payload)).toMatchObject({
      type: 'payment_intent.succeeded',
      paymentIntentId: stripe.of(id).id,
      error: null,
      processedAt: expect.any(Date) as Date,
    });
  });

  it('tells the sellers once, without a word about the buyer', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom), await pairOf(tom), await pairOf(eva)]);
    const payload = eventFor(id, 'succeeded');
    await send(payload);
    await eventually(() => {
      expect(mails).toHaveLength(2);
    });
    await send(payload);
    const { orders } = await stateOf(prisma, id);
    expect(jobs.map((job) => JSON.stringify(job)).sort()).toEqual(
      orders.map((order) => JSON.stringify({ kind: 'order', orderId: order.id, event: 'sold' })).sort(),
    );
    const notices = await system(async (tx) => {
      const list = [];
      for (const job of jobs) list.push(await composeNotice(tx, job));
      return list;
    });
    const ofTom = orders.find(({ sellerId }) => sellerId === tom.id);
    expect(notices).toContainEqual({
      userId: tom.id,
      title: 'Prodáno: Nike Dunk Low, Nike Dunk Low',
      data: { type: 'order.updated', orderId: ofTom?.id, role: 'seller' },
    });
    expect(mails.map(({ subject }) => subject).sort()).toEqual([
      'Prodáno: Nike Dunk Low',
      'Prodáno: Nike Dunk Low, Nike Dunk Low',
    ]);
    const said = JSON.stringify([notices, mails]);
    for (const secret of [RECIPIENT.name, RECIPIENT.phone, RECIPIENT.email, 'Evropská', '_secret_']) {
      expect(said).not.toContain(secret);
    }
  });

  it('reaches both sides over the socket, and then sends no push', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    const [seller, customer] = [await connect(tom.token), await connect(buyer.token)];
    await send(eventFor(id, 'succeeded'));
    const [order] = (await stateOf(prisma, id)).orders;
    const event = { orderId: order?.id, status: 'new', paymentStatus: 'paid' };
    await eventually(() => {
      expect(seller.got('order.updated')).toEqual([event]);
      expect(customer.got('order.updated')).toEqual([event]);
      expect(mails).toHaveLength(1);
    });
    expect(jobs).toEqual([]);
    for (const { socket } of [seller, customer]) socket.close(1000);
  });

  it('is sold also when the news comes after the reservation, as long as nobody else has the pair', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    await runOut(prisma, id);
    expect(await send(eventFor(id, 'succeeded'))).toBe(200);
    expect((await stateOf(prisma, id)).listings[0]?.status).toBe('sold');
    expect(stripe.refunded).toEqual([]);
  });

  it('shows the order to its seller only from now on', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    const seen = () =>
      withRequestContext(prisma, { kind: 'user', userId: tom.id, role: 'customer' }, (tx) =>
        tx.order.count({ where: { paymentId: id } }),
      );
    expect(await seen()).toBe(0);
    await send(eventFor(id, 'succeeded'));
    expect(await seen()).toBe(1);
  });
});

describe('repeated, late and simultaneous events', () => {
  it('counts one payment once, with the same event, with others and all at the same time', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom), await pairOf(eva)]);
    const same = eventFor(id, 'succeeded');
    const others = [1, 2, 3].map(() => eventFor(id, 'succeeded'));
    const answers = await Promise.all([same, same, same, ...others].map(send));
    expect(answers).toEqual([200, 200, 200, 200, 200, 200]);
    expect(await send(same)).toBe(200);
    expect(await ledgerOf(id)).toHaveLength(4);
    for (const { version } of (await stateOf(prisma, id)).listings) expect(version).toBe(2);
    await eventually(() => {
      expect(mails).toHaveLength(2);
    });
    expect(jobs).toHaveLength(2);
  });

  it('goes from processing to succeeded and never back', async () => {
    const listingId = await pairOf(tom);
    const id = await paymentIn('processing', [listingId]);
    const processing = eventFor(id, 'processing');
    expect(await send(processing)).toBe(200);
    const during = await stateOf(prisma, id);
    expect(during.payment.status).toBe('processing');
    // The bank may take longer than the buyer had: nobody gets the pair in the meantime.
    const until = during.listings[0]?.reservedUntil?.getTime() ?? 0;
    expect(until).toBeGreaterThan(during.payment.expiresAt.getTime());
    const withdrawal = await apiJson(`/listings/${listingId}/withdraw`, undefined, {
      token: tom.token,
      method: 'POST',
    });
    expect(withdrawal.status).toBe(409);

    stripe.move(id, 'succeeded');
    await send(eventFor(id, 'succeeded'));
    for (const [type, status] of [
      ['processing', 'processing'],
      ['canceled', 'canceled'],
      ['payment_failed', 'requires_payment_method'],
    ] as const) {
      expect(await send(eventFor(id, type, { status }))).toBe(200);
    }
    const after = await stateOf(prisma, id);
    expect(after.payment.status).toBe('succeeded');
    expect(after.orders[0]).toMatchObject({ status: 'new', paymentStatus: 'paid' });
    expect(after.listings[0]?.status).toBe('sold');
    expect(await ledgerOf(id)).toHaveLength(2);
  });

  it('changes nothing after a declined card', async () => {
    const id = await paymentIn('requires_payment_method', [await pairOf(tom)]);
    const before = await stateOf(prisma, id);
    const payload = eventFor(id, 'payment_failed');
    expect(await send(payload)).toBe(200);
    expect(await stateOf(prisma, id)).toEqual(before);
    expect((await eventRow(payload))?.processedAt).not.toBeNull();
  });
});

describe('a canceled payment', () => {
  it.each([
    ['abandoned', 'payment_expired'],
    ['requested_by_customer', 'buyer_cancelled'],
    [null, 'payment_failed'],
  ])('with the reason %s ends as %s and lets the pairs go', async (cancellation_reason, cancelReason) => {
    const id = await paymentIn('canceled', [await pairOf(tom), await pairOf(eva)]);
    expect(await send(eventFor(id, 'canceled', { cancellation_reason }))).toBe(200);
    const { payment, orders, listings } = await stateOf(prisma, id);
    expect(payment.status).toBe('canceled');
    for (const order of orders) {
      expect(order).toMatchObject({ status: 'cancelled', paymentStatus: 'pending', cancelReason });
      expect(order.cancelledAt).not.toBeNull();
    }
    for (const listing of listings)
      expect(listing).toMatchObject({ status: 'active', reservedPaymentId: null });
    expect(await ledgerOf(id)).toEqual([]);
    expect(jobs).toEqual([]);
  });
});

describe('an event that does not agree with our payment', () => {
  it.each([
    ['a smaller amount', { amount: 100, amount_received: 100 }],
    ['less received than asked for', { amount_received: 100 }],
    ['another currency', { currency: 'eur' }],
    ['another payment', { metadata: { payment_id: crypto.randomUUID() } }],
    ['no payment', { metadata: {} }],
  ])('sells nothing for %s', async (_name, change) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    const payload = eventFor(id, 'succeeded', change);
    expect(await send(payload)).toBe(200);
    const { payment, orders, listings } = await stateOf(prisma, id);
    expect([payment.status, orders[0]?.paymentStatus, listings[0]?.status]).toEqual([
      'requires_payment',
      'pending',
      'active',
    ]);
    expect(await ledgerOf(id)).toEqual([]);
    expect(await eventRow(payload)).toMatchObject({ error: 'mismatch' });
    expect(errors.mock.calls.join('\n')).toContain('payment_mismatch');
  });

  it('does not trust the id of a payment in an intent we do not know', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    const payload = eventFor(id, 'succeeded', { id: 'pi_other' });
    expect(await send(payload)).toBe(200);
    expect((await stateOf(prisma, id)).payment.status).toBe('requires_payment');
    expect(await eventRow(payload)).toMatchObject({ error: 'mismatch', paymentIntentId: 'pi_other' });
    expect(errors.mock.calls.join('\n')).toContain('payment_mismatch');
  });

  it('answers 200 to an unknown intent and notes it in the log', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const stranger = {
      id: `pi_${crypto.randomUUID()}`,
      status: 'succeeded',
      amount: 260_000,
      amount_received: 260_000,
      currency: 'czk',
      metadata: {},
      cancellation_reason: null,
      client_secret: null,
    };
    const payload = stripeEvent('payment_intent.succeeded', stranger);
    expect(await send(payload)).toBe(200);
    expect(await eventRow(payload)).toMatchObject({ error: 'unknown' });
    expect(warnings.mock.calls.join('\n')).toContain('payment_unknown');
    expect(stripe.refunded).toEqual([]);
  });
});

describe('a payment that comes after its reservation was lost', () => {
  /** Two pairs of two sellers; the first has gone to another buyer in the meantime. */
  async function lost(): Promise<{ id: string; taken: string; other: string; newOwner: string }> {
    const [taken, other] = [await pairOf(tom), await pairOf(eva)];
    const { payment } = await bought(buyer.token, [taken, other]);
    await runOut(prisma, payment.id);
    // The old payment is just being paid, so Stripe does not let it be canceled.
    stripe.move(payment.id, 'processing');
    const { payment: newer } = await bought(rival.token, [taken]);
    stripe.move(payment.id, 'succeeded');
    return { id: payment.id, taken, other, newOwner: newer.id };
  }
  const refunds = () => stripe.calls.filter(({ path }) => path === '/v1/refunds');

  it('gives back all of it, cancels every order and lets the other pairs go', async () => {
    const { id, taken, other, newOwner } = await lost();
    expect(await send(eventFor(id, 'succeeded'))).toBe(200);
    const { payment, orders, listings } = await stateOf(prisma, id);
    expect(payment.status).toBe('refunded');
    expect(orders).toHaveLength(2);
    for (const order of orders) {
      expect(order).toMatchObject({
        status: 'cancelled',
        paymentStatus: 'refunded',
        cancelReason: 'listing_unavailable',
        paidAt: null,
      });
      expect(order.refundedAt).not.toBeNull();
    }
    const holders = new Map(listings.map((l) => [l.id, [l.status, l.reservedPaymentId]]));
    expect(holders.get(taken)).toEqual(['active', newOwner]);
    expect(holders.get(other)).toEqual(['active', null]);
    expect(await ledgerOf(id)).toEqual([]);

    expect(stripe.refunded).toEqual([stripe.of(id).id]);
    const [request] = refunds();
    expect(request?.idempotencyKey).toBe(`refund:${id}`);
    expect(Object.fromEntries(request?.body ?? [])).toEqual({ payment_intent: stripe.of(id).id });

    await eventually(() => {
      expect(jobs).toEqual([{ kind: 'order', orderId: orders[0]?.id, event: 'refunded' }]);
    });
    const notice = await system((tx) =>
      composeNotice(tx, { kind: 'order', orderId: orders[0]?.id ?? '', event: 'refunded' }),
    );
    expect(notice).toMatchObject({
      userId: buyer.id,
      title: 'Objednávka byla zrušena, peníze vrátíme na kartu',
    });
    expect(mails).toEqual([]);
    const seenByEva = await withRequestContext(
      prisma,
      { kind: 'user', userId: eva.id, role: 'customer' },
      (tx) => tx.order.count({ where: { paymentId: id } }),
    );
    expect(seenByEva).toBe(0);
  });

  it('gives it back once, however many events there are', async () => {
    const { id } = await lost();
    const answers = await Promise.all([1, 2, 3].map(() => send(eventFor(id, 'succeeded'))));
    expect(answers).toEqual([200, 200, 200]);
    expect(await send(eventFor(id, 'succeeded'))).toBe(200);
    expect(stripe.refunded).toHaveLength(1);
    await eventually(() => {
      expect(jobs).toHaveLength(1);
    });
  });

  it('answers 500 while Stripe cannot give it back, and does it on the next delivery', async () => {
    const { id } = await lost();
    const payload = eventFor(id, 'succeeded');
    stripe.failure = ({ path }) => (path === '/v1/refunds' ? { status: 503, code: 'api_down' } : null);
    expect(await send(payload)).toBe(500);
    expect(await eventRow(payload)).toMatchObject({
      processedAt: null,
      error: expect.stringMatching(/^PaymentProviderError \w+$/) as string,
    });
    expect((await stateOf(prisma, id)).orders[0]?.paymentStatus).toBe('pending');
    expect(stripe.refunded).toEqual([]);

    stripe.failure = () => null;
    expect(await send(payload)).toBe(200);
    expect(await eventRow(payload)).toMatchObject({ error: null });
    expect((await stateOf(prisma, id)).payment.status).toBe('refunded');
    expect(stripe.refunded).toHaveLength(1);
  });

  it('gives nothing back twice when the answer of Stripe got lost', async () => {
    const { id } = await lost();
    const payload = eventFor(id, 'succeeded');
    stripe.afterwards = ({ path }) => {
      if (path === '/v1/refunds') throw new TypeError('the connection broke');
    };
    expect(await send(payload)).toBe(500);
    expect(stripe.refunded).toHaveLength(1);
    // Days later Stripe has forgotten the idempotency key, but not the refund.
    stripe.forgetKeys();
    stripe.afterwards = () => undefined;
    expect(await send(payload)).toBe(200);
    expect(stripe.refunded).toHaveLength(1);
    expect((await stateOf(prisma, id)).payment.status).toBe('refunded');
  });

  it('is given back also when the seller has changed the price after the reservation', async () => {
    const listingId = await pairOf(tom);
    const id = await paymentIn('succeeded', [listingId]);
    await runOut(prisma, id);
    const change = await apiJson(
      `/listings/${listingId}`,
      { priceCzk: 9_000 },
      { token: tom.token, method: 'PATCH' },
    );
    expect(change.status).toBe(200);
    expect(await send(eventFor(id, 'succeeded'))).toBe(200);
    const { payment, listings } = await stateOf(prisma, id);
    expect(payment.status).toBe('refunded');
    expect(listings[0]).toMatchObject({ status: 'active', priceCzk: 9_000 });
  });
});

describe('charge.refunded', () => {
  const charge = (paymentId: string) =>
    stripeEvent('charge.refunded', {
      id: 'ch_1',
      payment_intent: stripe.of(paymentId).id,
      amount_refunded: 10_000,
    });

  it('is a warning about a refund nobody made here, and changes nothing by itself', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    await send(eventFor(id, 'succeeded'));
    const before = await stateOf(prisma, id);
    expect(await send(charge(id))).toBe(200);
    expect(warnings.mock.calls.join('\n')).toContain('refund_outside_app');
    expect(await stateOf(prisma, id)).toEqual(before);
  });
});

describe('a failure on our side', () => {
  it('leaves nothing half done: 500, and the next delivery does it all', async () => {
    const id = await paymentIn('succeeded', [await pairOf(tom)]);
    const [order] = (await stateOf(prisma, id)).orders;
    const payload = eventFor(id, 'succeeded');
    // Somebody holds the order for longer than a transaction may last.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      isLocked = resolve;
    });
    const holder = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`select set_config('app.actor', 'system', true)`;
        await tx.$queryRaw`select 1 from public.orders where id = ${order?.id ?? ''}::uuid for update`;
        isLocked();
        await held;
      },
      { timeout: 20_000 },
    );
    await locked;
    expect(await send(payload)).toBe(500);
    release();
    await holder;
    const failed = await stateOf(prisma, id);
    expect([failed.payment.status, failed.listings[0]?.status]).toEqual(['requires_payment', 'active']);
    expect(await ledgerOf(id)).toEqual([]);
    expect(await eventRow(payload)).toMatchObject({ processedAt: null });
    expect(await send(payload)).toBe(200);
    expect((await stateOf(prisma, id)).listings[0]?.status).toBe('sold');
  }, 30_000);
});
