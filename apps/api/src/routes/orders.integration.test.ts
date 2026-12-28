import { ApiErrorBody, Order, OrdersPage } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../config.ts';
import { confirmOwnDelivery } from '../server/checkout/fulfil.ts';
import { withRequestContext, withSystemContext } from '../server/db/request-context.ts';
import { composeNotice } from '../server/notify/compose.ts';
import { queryString } from '../test/api.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf, open } from '../test/chat.ts';
import { bought, buy, RECIPIENT, runOut } from '../test/checkout.ts';
import { runCron } from '../test/cron.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing } from '../test/fixtures.ts';
import {
  catchNews,
  decide,
  ledgerOf,
  orderRow,
  paidPurchase,
  shippedDaysAgo,
  walletOf,
} from '../test/orders.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { connect, eventually } from '../test/sockets.ts';
import { deliverEvent, mockStripe, stripeEvent, type FakeStripe } from '../test/stripe.ts';

/** plan.md M5.6 and M6.2: from a paid order to a seller who has their money, once, whoever asks and how often. */
const prisma = testPrisma(4);
let stripe: FakeStripe;
let news: ReturnType<typeof catchNews>;
let buyer: Person;
let seller: Person;
let stranger: Person;
let admin: Person;

beforeAll(async () => {
  [stranger, admin] = await Promise.all([signedIn(prisma), signedIn(prisma, { role: 'admin' })]);
});
beforeEach(async () => {
  [buyer, seller] = await Promise.all([signedIn(prisma), signedIn(prisma)]);
  stripe = mockStripe();
  news = catchNews();
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

/** One paid pair for 2 500 Kč and the shipping. */
async function paidOrder(): Promise<string> {
  const { orderIds } = await paidPurchase(prisma, stripe, buyer, [[seller, 2_500]]);
  return orderIds[0] ?? '';
}
type Options = Parameters<typeof decide>[2];
const ship = (id: string, { token } = seller, options?: Options) =>
  decide(`/orders/${id}/ship`, token, options);
const confirm = (id: string, { token } = buyer, options?: Options) =>
  decide(`/orders/${id}/confirm-delivery`, token, options);
async function shippedOrder(): Promise<string> {
  const id = await paidOrder();
  expect((await ship(id)).status).toBe(200);
  return id;
}
const get = (id: string, { token } = buyer) => apiJson(`/orders/${id}`, undefined, { token });
const read = async (id: string, person = buyer) =>
  Order.parse(await bodyOf(await get(id, person), 'get', '/orders/{orderId}'));
async function list(person: Person, query: Parameters<typeof queryString>[0]): Promise<OrdersPage> {
  const res = await apiJson(`/orders?${queryString(query)}`, undefined, { token: person.token });
  return OrdersPage.parse(await bodyOf(res, 'get', '/orders'));
}
const stateIn = async (id: string) => {
  const { status, paymentStatus, deliveredBy } = await orderRow(prisma, id);
  return `${status}/${paymentStatus}/${deliveredBy}`;
};
const RELEASED = ['sale_released seller_available 2600', 'sale_released seller_pending -2600'];
const PAID = ['sale_paid external_stripe -2600', 'sale_paid seller_pending 2600'];
/** Pushes about this purchase; «Prodáno» of the payment itself may still be on its way. */
const pushes = () => news.jobs.filter((job) => job.kind === 'order' && job.event !== 'sold');
const codeOf = async (res: Response) => ApiErrorBody.parse(await res.json()).error.code;

describe('who sees an order', () => {
  it('is its buyer and its seller, each in their own role; nobody else, not even an admin', async () => {
    const id = await paidOrder();
    expect(await read(id)).toMatchObject({ myRole: 'buyer', status: 'new', paymentStatus: 'paid' });
    const sold = await read(id, seller);
    expect(sold).toMatchObject({ myRole: 'seller', recipient: RECIPIENT, fundsReleaseAt: null });
    expect(await read(id)).not.toHaveProperty('fundsReleaseAt');
    for (const person of [stranger, admin]) {
      const res = await get(id, person);
      expect(res.status).toBe(404);
      await bodyOf(res, 'get', '/orders/{orderId}', 404);
    }
    for (const missing of [crypto.randomUUID(), 'nonsense']) expect((await get(missing)).status).toBe(404);
    expect((await apiJson(`/orders/${id}`)).status).toBe(401);
  });

  it('does not show a seller what is not paid, nor what was paid too late', async () => {
    const pair = (await createActiveListing(prisma, seller.id)).listing.id;
    const { payment, orders } = await bought(buyer.token, [pair]);
    const id = orders[0]?.id ?? '';
    expect((await get(id, seller)).status).toBe(404);
    expect((await ship(id)).status).toBe(404);
    expect(await read(id)).toMatchObject({ status: 'new', paymentStatus: 'pending' });
    expect((await list(buyer, { role: 'buyer' })).items).toEqual([]);

    // Somebody else gets the pair, and then the money of the first buyer comes after all.
    await runOut(prisma, payment.id);
    stripe.move(payment.id, 'processing');
    expect((await buy(stranger.token, [pair])).status).toBe(201);
    stripe.move(payment.id, 'succeeded');
    await deliverEvent(stripeEvent('payment_intent.succeeded', stripe.of(payment.id)));
    expect((await get(id, seller)).status).toBe(404);
    expect((await list(seller, { role: 'seller' })).items).toEqual([]);
    expect((await list(buyer, { role: 'buyer' })).items).toMatchObject([
      { id, status: 'cancelled', paymentStatus: 'refunded', cancelReason: 'listing_unavailable' },
    ]);
  });

  it('knows the conversation about the pair, if there is one', async () => {
    const pair = (await createActiveListing(prisma, seller.id)).listing.id;
    const { orders } = await bought(buyer.token, [pair]);
    const id = orders[0]?.id ?? '';
    expect((await read(id)).items[0]?.conversationId).toBeNull();
    // Somebody else's conversation about the same pair is not theirs.
    await open(pair, stranger.token);
    expect((await read(id)).items[0]?.conversationId).toBeNull();
    const conversation = await open(pair, buyer.token);
    expect((await read(id)).items[0]?.conversationId).toBe(conversation.id);
  });
});

describe('GET /orders', () => {
  it('gives purchases and sales page by page from the newest, without a gap between equal times', async () => {
    const other = await signedIn(prisma);
    // One purchase is one moment: its two orders differ only by their ids.
    const first = await paidPurchase(prisma, stripe, buyer, [
      [seller, 2_500],
      [other, 1_500],
    ]);
    const second = await paidPurchase(prisma, stripe, buyer, [
      [seller, 1_000],
      [other, 900],
    ]);
    const expected = [...[...second.orderIds].sort().reverse(), ...[...first.orderIds].sort().reverse()];
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: OrdersPage = await list(buyer, {
        role: 'buyer',
        limit: '1',
        ...(cursor === null ? {} : { cursor }),
      });
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual(expected);

    const sales = await list(seller, { role: 'seller' });
    expect(sales.items.map(({ totalCzk, myRole }) => [totalCzk, myRole])).toEqual([
      [1_100, 'seller'],
      [2_600, 'seller'],
    ]);
    expect((await list(seller, { role: 'buyer' })).items).toEqual([]);
    expect((await list(admin, { role: 'seller' })).items).toEqual([]);
  });

  it('filters by status, and a cursor works only with its own filter', async () => {
    const [waiting, sent] = [await paidOrder(), await shippedOrder()];
    const ids = async (status: string[]) =>
      (await list(seller, { role: 'seller', status })).items.map(({ id }) => id);
    expect(await ids(['new'])).toEqual([waiting]);
    expect(await ids(['shipped'])).toEqual([sent]);
    expect(await ids(['new', 'shipped'])).toEqual([sent, waiting]);
    expect(await ids(['delivered', 'cancelled'])).toEqual([]);
    const { nextCursor } = await list(seller, { role: 'seller', limit: '1' });
    for (const query of [
      { role: 'buyer', cursor: nextCursor ?? '' },
      { role: 'seller', status: 'new', cursor: nextCursor ?? '' },
      { role: 'admin' },
      { role: 'seller', status: 'pending' },
      {},
    ]) {
      const res = await apiJson(`/orders?${queryString(query)}`, undefined, { token: seller.token });
      expect(res.status).toBe(400);
    }
    expect((await apiJson('/orders?role=buyer')).status).toBe(401);
  });
});

describe('POST /orders/{id}/ship', () => {
  it('sends the parcel, tells the buyer and starts the clock of the automatic delivery', async () => {
    const id = await paidOrder();
    const res = await ship(id, seller, { body: { trackingNumber: ' Z 123-456 ' } });
    const order = Order.parse(await bodyOf(res, 'post', '/orders/{orderId}/ship'));
    expect(order).toMatchObject({ status: 'shipped', trackingNumber: 'Z 123-456', myRole: 'seller' });
    const days = (Date.parse(order.autoDeliveryAt ?? '') - Date.parse(order.shippedAt ?? '')) / 86_400_000;
    expect(days).toBe(14);
    expect(await ledgerOf(prisma, id)).toEqual(PAID);
    await eventually(() => {
      expect(pushes()).toEqual([{ kind: 'order', orderId: id, event: 'shipped' }]);
    });
    const notice = await withSystemContext(prisma, (tx) =>
      composeNotice(tx, { kind: 'order', orderId: id, event: 'shipped' }),
    );
    expect(notice).toEqual({
      userId: buyer.id,
      title: 'Vaše objednávka je na cestě',
      data: { type: 'order.updated', orderId: id, role: 'buyer' },
    });
  });

  it.each([
    ['no body', undefined],
    ['an empty one', {}],
    ['only spaces', { trackingNumber: '   ' }],
  ])('does without a number: %s', async (_name, body) => {
    const id = await paidOrder();
    expect((await ship(id, seller, { body })).status).toBe(200);
    expect((await orderRow(prisma, id)).trackingNumber).toBeNull();
  });

  it('is only for its seller', async () => {
    const id = await paidOrder();
    for (const person of [buyer, stranger, admin]) expect((await ship(id, person)).status).toBe(404);
    expect((await decide(`/orders/${id}/ship`, undefined)).status).toBe(401);
    expect(await stateIn(id)).toBe('new/paid/null');
  });

  it('refuses what is not a number of a parcel, and a request without a key', async () => {
    const id = await paidOrder();
    for (const body of [
      { trackingNumber: 'x'.repeat(65) },
      { trackingNumber: 'Ž123' },
      { trackingNumber: '' },
      { note: 'x' },
    ]) {
      expect((await ship(id, seller, { body })).status).toBe(400);
    }
    expect((await ship(id, seller, { key: null })).status).toBe(400);
    expect(await stateIn(id)).toBe('new/paid/null');
  });

  it('happens once: a lost answer comes again, another tap is refused', async () => {
    const id = await paidOrder();
    const key = crypto.randomUUID();
    const body = { trackingNumber: 'A1' };
    const [first, same] = await Promise.all([
      ship(id, seller, { key, body }),
      ship(id, seller, { key, body }),
    ]);
    expect([first.status, same.status]).toEqual([200, 200]);
    expect(await first.json()).toEqual(await same.json());
    expect((await ship(id, seller, { key, body: { trackingNumber: 'B2' } })).status).toBe(422);
    const again = await ship(id, seller, { body: { trackingNumber: 'B2' } });
    expect([again.status, await codeOf(again)]).toEqual([409, 'invalid_state']);
    expect((await orderRow(prisma, id)).trackingNumber).toBe('A1');
    await eventually(() => {
      expect(pushes()).toHaveLength(1);
    });
  });
});

describe('POST /orders/{id}/confirm-delivery', () => {
  it('ends the order and gives the seller their money in the same moment', async () => {
    const id = await shippedOrder();
    expect(await walletOf(prisma, seller)).toEqual({ pending: 2_600, available: 0 });
    const res = await confirm(id);
    const order = Order.parse(await bodyOf(res, 'post', '/orders/{orderId}/confirm-delivery'));
    expect(order).toMatchObject({ status: 'delivered', deliveredBy: 'buyer', autoDeliveryAt: null });
    expect(await walletOf(prisma, seller)).toEqual({ pending: 0, available: 2_600 });
    expect(await ledgerOf(prisma, id)).toEqual([...PAID, ...RELEASED]);
    const { deliveredAt, fundsReleaseAt } = await read(id, seller);
    expect(fundsReleaseAt).toBe(deliveredAt);
  });

  it('is only for its buyer, and only once the parcel is on its way', async () => {
    const waiting = await paidOrder();
    const early = await confirm(waiting);
    expect([early.status, await codeOf(early)]).toEqual([409, 'invalid_state']);
    const id = await shippedOrder();
    for (const person of [seller, stranger, admin]) expect((await confirm(id, person)).status).toBe(404);
    expect((await decide(`/orders/${id}/confirm-delivery`, undefined)).status).toBe(401);
    expect((await confirm(id, buyer, { key: null })).status).toBe(400);
    expect(await stateIn(id)).toBe('shipped/paid/null');
  });

  it('counts once, however many taps there are', async () => {
    const id = await shippedOrder();
    const key = crypto.randomUUID();
    const answers = await Promise.all([
      confirm(id, buyer, { key }),
      confirm(id, buyer, { key }),
      confirm(id),
      confirm(id),
    ]);
    const statuses = answers.map(({ status }) => status);
    // Either the key that was sent twice was first, or one of the other two taps.
    expect([
      [200, 200, 409, 409],
      [409, 409, 200, 409],
      [409, 409, 409, 200],
    ]).toContainEqual(statuses);
    expect(await ledgerOf(prisma, id)).toEqual([...PAID, ...RELEASED]);
    expect(await walletOf(prisma, seller)).toEqual({ pending: 0, available: 2_600 });
  });

  it('reaches the open apps of both sides, and sends no push', async () => {
    const id = await shippedOrder();
    await eventually(() => {
      expect(pushes()).toHaveLength(1);
    });
    const [sellersPhone, buyersPhone] = [await connect(seller.token), await connect(buyer.token)];
    await confirm(id);
    const event = { orderId: id, status: 'delivered', paymentStatus: 'paid' };
    await eventually(() => {
      for (const phone of [sellersPhone, buyersPhone]) {
        expect(phone.got('order.updated')).toEqual([event]);
        expect(phone.got('badges')).toHaveLength(1);
      }
    });
    expect(pushes()).toHaveLength(1);
    for (const { socket } of [sellersPhone, buyersPhone]) socket.close(1000);
  });
});

describe('Cron', () => {
  it('confirms after 14 days for a buyer who says nothing, not a minute earlier', async () => {
    const [due, early] = [await shippedOrder(), await shippedOrder()];
    await shippedDaysAgo(prisma, due, 14);
    await shippedDaysAgo(prisma, early, 13.99);
    await runCron();
    expect(await stateIn(due)).toBe('delivered/paid/auto');
    expect(await stateIn(early)).toBe('shipped/paid/null');
    await runCron();
    expect(await ledgerOf(prisma, due)).toEqual([...PAID, ...RELEASED]);
    expect(await walletOf(prisma, seller)).toEqual({ pending: 2_600, available: 2_600 });
  });

  it('meets the buyer and itself on the same order: one delivery, one release', async () => {
    for (let round = 0; round < 5; round += 1) {
      const id = await shippedOrder();
      await shippedDaysAgo(prisma, id, 15);
      const [answer] = await Promise.all([confirm(id), runCron(), runCron()]);
      const by = (await orderRow(prisma, id)).deliveredBy;
      expect([answer.status, by]).toEqual(answer.status === 200 ? [200, 'buyer'] : [409, 'auto']);
      expect(await ledgerOf(prisma, id)).toEqual([...PAID, ...RELEASED]);
    }
    expect(await walletOf(prisma, seller)).toEqual({ pending: 0, available: 13_000 });
  });

  it('gets to the others when the books of one order are wrong', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const [broken, fine] = [await shippedOrder(), await shippedOrder()];
    await shippedDaysAgo(prisma, broken, 16);
    await shippedDaysAgo(prisma, fine, 15);
    // Its money has left already: such an order must not be delivered as if nothing had happened.
    const other = await signedIn(prisma);
    await withSystemContext(prisma, (tx) =>
      tx.ledgerTransaction.create({
        data: {
          kind: 'sale_released',
          idempotencyKey: `sale_released:${broken}`,
          orderId: broken,
          createdBy: other.id,
        },
      }),
    );
    await runCron();
    expect(await stateIn(broken)).toBe('shipped/paid/null');
    expect(await stateIn(fine)).toBe('delivered/paid/auto');
    expect(errors.mock.calls.join('\n')).toContain('auto_delivery_failed');
    // Not to be found by the Cron of another test.
    await shippedDaysAgo(prisma, broken, 0);
  });
});

describe('WALLET_HOLD_DAYS', () => {
  const holding = { ...readConfig(env), WALLET_HOLD_DAYS: 7 };
  const deliver = (id: string) =>
    confirmOwnDelivery(
      { prisma, config: holding, onChange: () => undefined },
      { userId: buyer.id, key: crypto.randomUUID(), orderId: id },
    );
  const deliveredDaysAgo = (id: string, days: number) =>
    withSystemContext(prisma, (tx) =>
      tx.order.update({
        where: { id },
        data: { deliveredAt: new Date(Date.now() - days * 86_400_000) },
      }),
    );

  it('keeps the money waiting until Cron finds its time has come, once', async () => {
    const id = await shippedOrder();
    await deliver(id);
    expect(await stateIn(id)).toBe('delivered/paid/buyer');
    expect(await walletOf(prisma, seller)).toEqual({ pending: 2_600, available: 0 });
    // The binding is typed by the value it has in wrangler.jsonc.
    const held = { WALLET_HOLD_DAYS: '7' } as unknown as Partial<Env>;
    await deliveredDaysAgo(id, 6.9);
    await runCron(held);
    expect(await ledgerOf(prisma, id)).toEqual(PAID);
    await deliveredDaysAgo(id, 7);
    await Promise.all([runCron(held), runCron(held)]);
    await runCron(held);
    expect(await ledgerOf(prisma, id)).toEqual([...PAID, ...RELEASED]);
    expect((await orderRow(prisma, id)).fundsReleasedAt).not.toBeNull();
  });

  it('lets go of what was held when it is set to 0 again', async () => {
    const id = await shippedOrder();
    await deliver(id);
    await runCron();
    expect(await walletOf(prisma, seller)).toEqual({ pending: 0, available: 2_600 });
  });
});

describe('the database itself', () => {
  const system = (sql: (tx: Parameters<Parameters<typeof withSystemContext>[1]>[0]) => Promise<unknown>) =>
    withSystemContext(prisma, sql);

  it('lets nobody but the system write an order', async () => {
    const id = await paidOrder();
    for (const { id: userId, role } of [
      { ...buyer, role: 'customer' as const },
      { ...seller, role: 'customer' as const },
      { ...admin, role: 'admin' as const },
    ]) {
      const { count } = await withRequestContext(prisma, { kind: 'user', userId, role }, (tx) =>
        tx.order.updateMany({ where: { id }, data: { status: 'shipped', shippedAt: new Date() } }),
      );
      expect(count).toBe(0);
    }
    expect(await stateIn(id)).toBe('new/paid/null');
  });

  it('refuses to skip a step, to end twice and to take released money back', async () => {
    const id = await paidOrder();
    const set = (data: object) => system((tx) => tx.order.update({ where: { id }, data }));
    await expect(set({ status: 'delivered' })).rejects.toThrow(/not allowed/);
    await expect(set({ status: 'cancelled', paymentStatus: 'refunded' })).rejects.toThrow(/refund has begun/);
    await ship(id);
    await confirm(id);
    await expect(set({ fundsReleasedAt: null })).rejects.toThrow(/stays released/);
    await expect(set({ status: 'cancelled', paymentStatus: 'refunded' })).rejects.toThrow(/not allowed/);
    await expect(
      system((tx) =>
        tx.ledgerTransaction.create({
          data: { kind: 'sale_refunded', idempotencyKey: `sale_refunded:${id}`, orderId: id },
        }),
      ),
    ).rejects.toThrow();
  });
});
