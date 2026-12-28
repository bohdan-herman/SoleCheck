import { ApiErrorBody, Order, OrdersPage } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../config.ts';
import { cancelOrder, CLAIM_SECONDS, finishRefunds, type RefundDeps } from '../server/checkout/refund.ts';
import { REQUEST_TX_OPTIONS, withSystemContext } from '../server/db/request-context.ts';
import { autoDeliver } from '../server/jobs/auto-deliver.ts';
import { ApiError } from '../server/security/errors.ts';
import {
  createStripeGateway,
  PaymentProviderError,
  REFUND_ORDER_MAX_MS,
  type StripeGateway,
} from '../server/stripe/client.ts';
import { queryString } from '../test/api.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf } from '../test/chat.ts';
import { bought, RECIPIENT, stateOf } from '../test/checkout.ts';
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
import { eventually } from '../test/sockets.ts';
import { deliverEvent, mockStripe, stripeEvent, type FakeStripe, type StripeCall } from '../test/stripe.ts';

/** plan.md M5.8: an admin moves orders and cancels them; whatever fails, the money moves exactly once. */
const prisma = testPrisma(8);
let stripe: FakeStripe;
let news: ReturnType<typeof catchNews>;
let buyer: Person;
let seller: Person;
let admin: Person;

beforeAll(async () => {
  admin = await signedIn(prisma, { role: 'admin' });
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

type Purchase = { paymentId: string; orderId: string; listingId: string };
async function paidOrder(): Promise<Purchase> {
  const { paymentId, orderIds, listingIds } = await paidPurchase(prisma, stripe, buyer, [[seller, 2_500]]);
  return { paymentId, orderId: orderIds[0] ?? '', listingId: listingIds[0] ?? '' };
}
type Options = Parameters<typeof decide>[2];
const REASON = 'Prodejce pár nemá.';
const cancel = (id: string, options: Options = {}, { token } = admin) =>
  decide(`/admin/orders/${id}/cancel`, token, { body: { reason: REASON }, ...options });
const setStatus = (id: string, status: string, options: Options = {}, { token } = admin) =>
  decide(`/admin/orders/${id}/status`, token, { body: { status }, ...options });
const ship = (id: string) => decide(`/orders/${id}/ship`, seller.token);
const confirm = (id: string) => decide(`/orders/${id}/confirm-delivery`, buyer.token);
const errorOf = async (res: Response) => `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
const stateIn = async (id: string) => {
  const { status, paymentStatus, refundStartedAt } = await orderRow(prisma, id);
  return `${status}/${paymentStatus}${refundStartedAt === null ? '' : '/refunding'}`;
};
const listingRow = (id: string) =>
  withSystemContext(prisma, (tx) => tx.listing.findUniqueOrThrow({ where: { id } }));
const paymentStatus = async (id: string) => (await stateOf(prisma, id)).payment.status;
const auditOf = (id: string) =>
  withSystemContext(prisma, (tx) =>
    tx.auditLog.findMany({ where: { targetType: 'order', targetId: id }, orderBy: { id: 'asc' } }),
  );
/** As if nobody had asked about the refund for that long. */
const forgottenFor = (id: string, minutes: number) =>
  withSystemContext(
    prisma,
    (tx) =>
      tx.$executeRaw`update public.orders set refund_claimed_at = now() - make_interval(mins => ${minutes}::int)
        where id = ${id}::uuid`,
  );
type RefundOrder = StripeGateway['refundOrder'];
/** What a refund works with, asking Stripe in another way than usual. */
const depsWith = (refundOrder: (ask: RefundOrder) => RefundOrder): RefundDeps => {
  const gateway = createStripeGateway(env);
  return {
    prisma,
    config: readConfig(env),
    onChange: () => undefined,
    stripe: () => ({ ...gateway, refundOrder: refundOrder((refund) => gateway.refundOrder(refund)) }),
  };
};
type By = { by?: Person; key?: string };
const cancelBy = (
  deps: RefundDeps,
  orderId: string,
  { by = admin, key = crypto.randomUUID() }: By = {},
): Promise<Order> =>
  cancelOrder(deps, { adminId: by.id, key, orderId }, { reason: REASON, relistListing: true });
/** The cancellation as the route does it, with something happening right after the refund. */
function cancelWith(orderId: string, between: (deps: RefundDeps) => Promise<unknown>): Promise<Order> {
  const deps = depsWith((ask) => async (refund) => {
    const refusal = await ask(refund);
    await between(deps);
    return refusal;
  });
  return cancelBy(deps, orderId);
}
/** A cancellation that has asked Stripe and does not get on until it is told how Stripe has answered. */
async function startSlow(orderId: string, options: By = {}) {
  let answer: (ask: ReturnType<RefundOrder>) => void = () => undefined;
  const answered = new Promise<string | null>((resolve) => {
    answer = resolve;
  });
  let hasAsked: () => void = () => undefined;
  const asked = new Promise<void>((resolve) => {
    hasAsked = resolve;
  });
  let money: () => ReturnType<RefundOrder> = () => Promise.resolve(null);
  const end = cancelBy(
    depsWith((ask) => (refund) => {
      money = () => ask(refund);
      hasAsked();
      return answered;
    }),
    orderId,
    options,
  ).then(
    ({ status }) => status as string,
    (error: unknown) => (error instanceof ApiError ? error.code : String(error)),
  );
  const refused = await Promise.race([asked.then(() => null), end]);
  if (refused !== null) throw new Error(refused);
  return {
    /** Stripe says no for a reason it does not keep under the key. */
    refuse: () => {
      answer(Promise.resolve('parameter_invalid'));
      return end;
    },
    /** Stripe gives the money back. */
    pay: () => {
      answer(money());
      return end;
    },
  };
}
const isRefund = ({ method, path }: StripeCall) => method === 'POST' && path === '/v1/refunds';
/** Stripe does what it is asked to, and nobody learns about it. */
const loseAnswers = () => {
  stripe.afterwards = (call) => {
    if (isRefund(call)) throw new TypeError('connection lost');
  };
};
const work = () => {
  stripe.failure = () => null;
  stripe.afterwards = () => undefined;
  stripe.refundRefusal = null;
  stripe.refundStatus = 'succeeded';
};

const PAID = ['sale_paid external_stripe -2600', 'sale_paid seller_pending 2600'];
const REFUNDED = ['sale_refunded external_stripe 2600', 'sale_refunded seller_pending -2600'];
const RELEASED = ['sale_released seller_available 2600', 'sale_released seller_pending -2600'];

describe('who may', () => {
  it('only an admin, for each of the four operations', async () => {
    const { orderId } = await paidOrder();
    for (const { token } of [buyer, seller]) {
      expect((await apiJson('/admin/orders', undefined, { token })).status).toBe(403);
      expect((await apiJson(`/admin/orders/${orderId}`, undefined, { token })).status).toBe(403);
      expect((await setStatus(orderId, 'shipped', {}, { ...buyer, token })).status).toBe(403);
      expect((await cancel(orderId, {}, { ...buyer, token })).status).toBe(403);
    }
    expect((await apiJson('/admin/orders')).status).toBe(401);
    expect((await decide(`/admin/orders/${orderId}/cancel`, undefined, { body: {} })).status).toBe(401);
    expect(await stateIn(orderId)).toBe('new/paid');
    for (const id of [crypto.randomUUID(), 'nonsense']) {
      expect((await apiJson(`/admin/orders/${id}`, undefined, { token: admin.token })).status).toBe(404);
      expect((await setStatus(id, 'shipped')).status).toBe(404);
      expect((await cancel(id)).status).toBe(404);
    }
    expect(stripe.refunds).toEqual([]);
  });
});

describe('GET /admin/orders', () => {
  const list = async (query: Parameters<typeof queryString>[0]) => {
    const res = await apiJson(`/admin/orders?${queryString(query)}`, undefined, { token: admin.token });
    return OrdersPage.parse(await bodyOf(res, 'get', '/admin/orders'));
  };

  it('has the orders of everybody from the newest, filtered by status and payment', async () => {
    const { orderId } = await paidOrder();
    const pair = (await createActiveListing(prisma, seller.id)).listing.id;
    const unpaid = (await bought(buyer.token, [pair])).orders[0]?.id;
    const newest = async (query: Parameters<typeof queryString>[0]) =>
      (await list({ ...query, limit: '1' })).items[0]?.id;
    expect(await newest({})).toBe(unpaid);
    expect(await newest({ paymentStatus: 'pending' })).toBe(unpaid);
    expect(await newest({ paymentStatus: 'paid' })).toBe(orderId);
    expect(await newest({ paymentStatus: 'paid', status: ['new', 'shipped'] })).toBe(orderId);
    await ship(orderId);
    expect(await newest({ status: 'shipped' })).toBe(orderId);

    const first = await list({ limit: '1' });
    const next = await list({ limit: '1', cursor: first.nextCursor ?? '' });
    expect(next.items[0]?.id).toBe(orderId);
    const res = await apiJson('/admin/orders?paymentStatus=free', undefined, { token: admin.token });
    expect(res.status).toBe(400);
  });

  it('gives the detail with both sides, and no way into their conversation', async () => {
    const { orderId, listingId } = await paidOrder();
    await decide('/conversations', buyer.token, { body: { listingId } });
    const res = await apiJson(`/admin/orders/${orderId}`, undefined, { token: admin.token });
    const order = Order.parse(await bodyOf(res, 'get', '/admin/orders/{orderId}'));
    expect(order).toMatchObject({
      myRole: 'admin',
      buyer: { id: buyer.id },
      seller: { id: seller.id },
      recipient: RECIPIENT,
      items: [{ conversationId: null }],
    });
    expect(order).not.toHaveProperty('fundsReleaseAt');
  });
});

describe('POST /admin/orders/{id}/status', () => {
  it('takes the steps nobody else has taken, in their order, and remembers who and why', async () => {
    const { orderId } = await paidOrder();
    expect(await errorOf(await setStatus(orderId, 'delivered'))).toBe('409 invalid_state');
    const res = await setStatus(orderId, 'shipped', {
      body: { status: 'shipped', note: ' doklad v e-mailu ' },
    });
    const shipped = Order.parse(await bodyOf(res, 'post', '/admin/orders/{orderId}/status'));
    expect(shipped).toMatchObject({ status: 'shipped', myRole: 'admin', trackingNumber: null });
    expect(await errorOf(await setStatus(orderId, 'shipped'))).toBe('409 invalid_state');
    const delivered = Order.parse(await (await setStatus(orderId, 'delivered')).json());
    expect(delivered).toMatchObject({ status: 'delivered', deliveredBy: 'admin' });
    expect(await walletOf(prisma, seller)).toEqual({ pending: 0, available: 2_600 });
    const audit = await auditOf(orderId);
    expect(audit.map(({ actorId, action, data }) => ({ actorId, action, data }))).toEqual([
      {
        actorId: admin.id,
        action: 'order.status',
        data: { from: 'new', to: 'shipped', note: 'doklad v e-mailu' },
      },
      { actorId: admin.id, action: 'order.status', data: { from: 'shipped', to: 'delivered' } },
    ]);
  });

  it('happens once for one key, and never to an order that is not paid', async () => {
    const { orderId } = await paidOrder();
    const key = crypto.randomUUID();
    const answers = await Promise.all([1, 2, 3].map(() => setStatus(orderId, 'shipped', { key })));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(await auditOf(orderId)).toHaveLength(1);
    expect((await setStatus(orderId, 'delivered', { key })).status).toBe(422);
    expect((await setStatus(orderId, 'delivered', { key: null })).status).toBe(400);
    expect((await setStatus(orderId, 'cancelled')).status).toBe(400);

    const pair = (await createActiveListing(prisma, seller.id)).listing.id;
    const unpaid = (await bought(buyer.token, [pair])).orders[0]?.id ?? '';
    expect(await errorOf(await setStatus(unpaid, 'shipped'))).toBe('409 invalid_state');
  });
});

describe('POST /admin/orders/{id}/cancel', () => {
  it('gives the money back, reverses the books and puts the pair on sale again', async () => {
    const logs = vi.spyOn(console, 'log');
    const { orderId, listingId, paymentId } = await paidOrder();
    const res = await cancel(orderId);
    const order = Order.parse(await bodyOf(res, 'post', '/admin/orders/{orderId}/cancel'));
    expect(order).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'refunded',
      cancelReason: 'admin',
      cancelNote: REASON,
    });
    expect(order.refundedAt).not.toBeNull();
    expect(stripe.refunds).toMatchObject([
      { amount: 260_000, metadata: { order_id: orderId, attempt: '1' } },
    ]);
    expect(stripe.calls.find(isRefund)?.idempotencyKey).toBe(`refund:${orderId}`);
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
    expect(await walletOf(prisma, seller)).toEqual({ pending: 0, available: 0 });
    expect(await paymentStatus(paymentId)).toBe('refunded');

    expect(await listingRow(listingId)).toMatchObject({
      status: 'active',
      soldOrderId: null,
      reservedPaymentId: null,
      reservedUntil: null,
    });
    // Anybody can find it and buy it again.
    expect((await apiJson(`/listings/${listingId}`)).status).toBe(200);
    const again = await bought((await signedIn(prisma)).token, [listingId]);
    expect(again.orders).toHaveLength(1);

    expect(await auditOf(orderId)).toMatchObject([
      { actorId: admin.id, action: 'order.cancel', data: { from: 'new', totalCzk: 2_600, isRelisted: true } },
    ]);
    await eventually(() => {
      expect(news.jobs).toContainEqual({ kind: 'order', orderId, event: 'refunded' });
      expect(news.mails.map(({ template }) => template)).toContain('order_cancelled');
    });
    const mail = news.mails.find(({ template }) => template === 'order_cancelled');
    const { email } = await withSystemContext(prisma, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id: buyer.id } }),
    );
    expect(mail?.to).toBe(email);
    expect(mail?.text).toMatch(/2\s600\sKč/);
    // Neither the address of the buyer nor the reason leaves the app.
    const everything = JSON.stringify([mail?.text, news.jobs, logs.mock.calls]);
    for (const secret of [...Object.values(RECIPIENT), REASON]) expect(everything).not.toContain(secret);
    // Both sides can read why.
    for (const { token } of [buyer, seller]) {
      const seen = Order.parse(await (await apiJson(`/orders/${orderId}`, undefined, { token })).json());
      expect(seen.cancelNote).toBe(REASON);
    }
  });

  it('leaves the pair sold when the admin says so', async () => {
    const { orderId, listingId } = await paidOrder();
    await ship(orderId);
    expect((await cancel(orderId, { body: { reason: REASON, relistListing: false } })).status).toBe(200);
    expect(await stateIn(orderId)).toBe('cancelled/refunded');
    expect(await listingRow(listingId)).toMatchObject({ status: 'sold', soldOrderId: orderId });
  });

  it('gives back only the part of its order, and all pairs of it go on sale', async () => {
    const other = await signedIn(prisma);
    const { paymentId, orderIds, listingIds } = await paidPurchase(prisma, stripe, buyer, [
      [seller, 2_500],
      [seller, 700],
      [other, 1_000],
    ]);
    const orders = await Promise.all(orderIds.map((id) => orderRow(prisma, id)));
    const mine = orders.find(({ sellerId }) => sellerId === seller.id)?.id ?? '';
    const rest = orders.find(({ sellerId }) => sellerId === other.id)?.id ?? '';
    expect((await cancel(mine)).status).toBe(200);
    expect(stripe.refunds.map(({ amount }) => amount)).toEqual([330_000]);
    expect(await paymentStatus(paymentId)).toBe('partially_refunded');
    expect(await stateIn(rest)).toBe('new/paid');
    const statuses = await Promise.all(listingIds.map(async (id) => (await listingRow(id)).status));
    expect(statuses).toEqual(['active', 'active', 'sold']);
    expect((await cancel(rest)).status).toBe(200);
    expect(stripe.refunds.map(({ amount }) => amount)).toEqual([330_000, 110_000]);
    expect(await paymentStatus(paymentId)).toBe('refunded');
  });

  it('cancels two orders of one payment at the same time', async () => {
    const other = await signedIn(prisma);
    const { paymentId, orderIds } = await paidPurchase(prisma, stripe, buyer, [
      [seller, 2_500],
      [other, 1_000],
    ]);
    const answers = await Promise.all(orderIds.map((id) => cancel(id)));
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(stripe.refunds).toHaveLength(2);
    expect(await paymentStatus(paymentId)).toBe('refunded');
  });

  it('refuses what cannot be cancelled, before Stripe hears of it', async () => {
    const { orderId } = await paidOrder();
    for (const body of [{}, { reason: 'ab' }, { reason: '  a  ' }, { reason: 'x'.repeat(301) }]) {
      expect((await cancel(orderId, { body })).status).toBe(400);
    }
    expect((await cancel(orderId, { key: null })).status).toBe(400);
    await ship(orderId);
    await confirm(orderId);
    expect(await errorOf(await cancel(orderId))).toBe('409 funds_released');
    const pair = (await createActiveListing(prisma, seller.id)).listing.id;
    const unpaid = (await bought(buyer.token, [pair])).orders[0]?.id ?? '';
    expect(await errorOf(await cancel(unpaid))).toBe('409 invalid_state');
    expect(stripe.count('POST', /refunds/)).toBe(0);
  });

  it('answers a repeated request with the cancelled order; another one is refused', async () => {
    const { orderId } = await paidOrder();
    const key = crypto.randomUUID();
    expect((await cancel(orderId, { key })).status).toBe(200);
    const again = await cancel(orderId, { key });
    expect([again.status, Order.parse(await again.json()).status]).toEqual([200, 'cancelled']);
    expect(await errorOf(await cancel(orderId))).toBe('409 invalid_state');
    expect((await cancel(orderId, { key, body: { reason: 'jiný důvod' } })).status).toBe(422);
    expect(stripe.refunds).toHaveLength(1);
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
  });

  it('does not even begin without a key of Stripe', async () => {
    const { orderId } = await paidOrder();
    const deps = {
      prisma,
      config: readConfig(env),
      stripe: () => {
        throw new PaymentProviderError('not_configured', true);
      },
      onChange: () => undefined,
    };
    const request = { adminId: admin.id, key: crypto.randomUUID(), orderId };
    await expect(cancelOrder(deps, request, { reason: REASON, relistListing: true })).rejects.toThrow(
      PaymentProviderError,
    );
    expect(await stateIn(orderId)).toBe('new/paid');
  });
});

describe('between the two transactions', () => {
  it('nobody can ship, confirm or deliver an order whose money is on its way back', async () => {
    const { orderId } = await paidOrder();
    await ship(orderId);
    await shippedDaysAgo(prisma, orderId, 20);
    const meanwhile: string[] = [];
    const cancelled = await cancelWith(orderId, async (deps) => {
      meanwhile.push(await errorOf(await confirm(orderId)));
      meanwhile.push(await errorOf(await setStatus(orderId, 'delivered')));
      meanwhile.push(await errorOf(await cancel(orderId)));
      await autoDeliver(deps);
      meanwhile.push(await stateIn(orderId));
      // The reason is not there until the refund is: Stripe may still refuse it.
      const seen = await apiJson(`/orders/${orderId}`, undefined, { token: buyer.token });
      meanwhile.push(String(Order.parse(await seen.json()).cancelNote));
    });
    expect(cancelled.status).toBe('cancelled');
    const refused = '409 refund_in_progress';
    expect(meanwhile).toEqual([refused, refused, refused, 'shipped/paid/refunding', 'null']);
    expect(stripe.count('POST', /refunds/)).toBe(1);
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
  });

  it('two admins at once make one refund and one cancellation', async () => {
    const { orderId } = await paidOrder();
    const second = await signedIn(prisma, { role: 'admin' });
    const answers = await Promise.all([cancel(orderId), cancel(orderId, {}, second), cancel(orderId)]);
    // Whoever comes after the end hears that there is nothing to cancel any more.
    for (const { status } of answers) expect([200, 409]).toContain(status);
    expect(answers.map(({ status }) => status)).toContain(200);
    expect(stripe.refunds).toHaveLength(1);
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
    expect(await auditOf(orderId)).toHaveLength(1);
    await eventually(() => {
      expect(news.mails.filter(({ template }) => template === 'order_cancelled')).toHaveLength(1);
    });
  });
});

describe('one at a time', () => {
  const other = () => signedIn(prisma, { role: 'admin' });
  const errors: string[] = [];
  beforeEach(() => {
    errors.length = 0;
    vi.spyOn(console, 'error').mockImplementation((line) => {
      errors.push(String(line));
    });
  });
  const expectCancelled = async (orderId: string) => {
    expect(await stateIn(orderId)).toBe('cancelled/refunded');
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
    expect(stripe.refunds).toHaveLength(1);
    expect(await auditOf(orderId)).toHaveLength(1);
    expect(await orderRow(prisma, orderId)).toMatchObject({ refundClaim: null, refundClaimedAt: null });
  };

  it('a claim lasts longer than the longest refund', () => {
    const transaction = REQUEST_TX_OPTIONS.maxWait + REQUEST_TX_OPTIONS.timeout;
    expect(CLAIM_SECONDS * 1_000).toBeGreaterThan(2 * (transaction + REFUND_ORDER_MAX_MS + transaction));
  });

  it('a refusal of the first never leaves the refund of the second behind', async () => {
    const { orderId } = await paidOrder();
    const first = await startSlow(orderId);
    const second = await startSlow(orderId, { by: await other() }).catch(() => null);
    const lastly: string[] = [await first.refuse()];
    if (second !== null) lastly.push(await second.pay());
    // The money and the order tell the same story.
    expect(await stateIn(orderId)).toBe(stripe.refunds.length === 0 ? 'new/paid' : 'cancelled/refunded');
    expect(lastly[0]).toBe('payment_provider_error');
  });

  it('the second hears that the money is going back, and Stripe hears nothing of the second', async () => {
    const { orderId, paymentId } = await paidOrder();
    const key = crypto.randomUUID();
    const first = await startSlow(orderId, { key });
    for (const by of [admin, await other()]) {
      const res = await cancel(orderId, { key }, by);
      expect(res.status).toBe(409);
      const { error } = ApiErrorBody.parse(await bodyOf(res, 'post', '/admin/orders/{orderId}/cancel', 409));
      expect(error).toMatchObject({
        code: 'refund_in_progress',
        message: 'Vracení peněz právě probíhá. Zkuste to za chvíli.',
      });
    }
    await finishRefunds(depsWith((ask) => ask));
    const { id: intentId } = stripe.of(paymentId);
    const isAboutUs = ({ body, query }: StripeCall) =>
      [body, query].some((params) => params.get('payment_intent') === intentId);
    expect(stripe.calls.filter(isAboutUs)).toEqual([]);
    expect(await first.pay()).toBe('cancelled');
    // The same request once more gets what it has asked for.
    expect((await cancel(orderId, { key })).status).toBe(200);
    await expectCancelled(orderId);
  });

  it('whoever is late cannot take the mark back from Cron', async () => {
    const { orderId } = await paidOrder();
    const late = await startSlow(orderId);
    await forgottenFor(orderId, 3);
    let answerOfLate = '';
    // Cron has taken over and Stripe has just given the money back.
    await finishRefunds(
      depsWith((ask) => async (refund) => {
        if (refund.orderId !== orderId) return ask(refund);
        const refusal = await ask(refund);
        answerOfLate = await late.refuse();
        expect(await stateIn(orderId)).toBe('new/paid/refunding');
        return refusal;
      }),
    );
    expect(answerOfLate).toBe('refund_in_progress');
    await expectCancelled(orderId);
  });

  it('an admin takes over after the time too, and the late one ends the same refund', async () => {
    const { orderId } = await paidOrder();
    const late = await startSlow(orderId);
    await forgottenFor(orderId, 3);
    const second = await startSlow(orderId, { by: await other() });
    expect(await late.pay()).toBe('cancelled');
    expect(await second.pay()).toBe('cancelled');
    await expectCancelled(orderId);
  });

  it('money that has gone back ends the order even without the mark', async () => {
    const { orderId, listingId } = await paidOrder();
    const late = await startSlow(orderId);
    await forgottenFor(orderId, 3);
    const second = await startSlow(orderId, { by: await other() });
    expect(await second.refuse()).toBe('payment_provider_error');
    expect(await stateIn(orderId)).toBe('new/paid');
    // The seller goes on, not knowing of anything.
    expect((await ship(orderId)).status).toBe(200);
    expect(await late.pay()).toBe('cancelled');
    await expectCancelled(orderId);
    expect(await orderRow(prisma, orderId)).toMatchObject({ cancelNote: REASON, cancelReason: 'admin' });
    expect(await auditOf(orderId)).toMatchObject([{ actorId: admin.id }]);
    expect((await listingRow(listingId)).status).toBe('active');
    expect(errors.join('\n')).toContain('refund_mark_restored');
  });

  it('money that has gone back after the delivery is loud in the log', async () => {
    const { orderId } = await paidOrder();
    const late = await startSlow(orderId);
    await forgottenFor(orderId, 3);
    const second = await startSlow(orderId, { by: await other() });
    await second.refuse();
    await ship(orderId);
    await confirm(orderId);
    expect(await late.pay()).toBe('funds_released');
    expect(await stateIn(orderId)).toBe('delivered/paid');
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...RELEASED]);
    expect(errors.find((line) => line.includes('refund_after_delivery'))).toContain(orderId);
  });

  it('a key of ours that Stripe refuses says nothing about a request sent before', async () => {
    const { orderId } = await paidOrder();
    stripe.failure = (call) => (isRefund(call) ? { status: 401 } : null);
    expect((await cancel(orderId)).status).toBe(502);
    expect(await stateIn(orderId)).toBe('new/paid/refunding');
    work();
    expect((await cancel(orderId)).status).toBe(200);
    await expectCancelled(orderId);
  });
});

describe('when Stripe refuses', () => {
  it('nothing has changed, and the next attempt is a new one', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { orderId, listingId } = await paidOrder();
    const key = crypto.randomUUID();
    stripe.refundRefusal = 'insufficient_funds';
    const res = await cancel(orderId, { key });
    expect(res.status).toBe(502);
    await bodyOf(res, 'post', '/admin/orders/{orderId}/cancel', 502);
    expect(await stateIn(orderId)).toBe('new/paid');
    expect(await orderRow(prisma, orderId)).toMatchObject({ cancelNote: null, refundRequestedBy: null });
    expect((await listingRow(listingId)).status).toBe('sold');
    expect(await ledgerOf(prisma, orderId)).toEqual(PAID);
    expect(errors.mock.calls.join('\n')).toContain('refund_refused');

    // The order goes on, and Stripe would only repeat its refusal to the old key.
    expect((await ship(orderId)).status).toBe(200);
    work();
    expect((await cancel(orderId, { key })).status).toBe(200);
    expect(stripe.calls.filter(isRefund).map(({ idempotencyKey }) => idempotencyKey)).toEqual([
      `refund:${orderId}`,
      `refund:${orderId}:2`,
    ]);
    expect(stripe.refunds).toHaveLength(1);
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
  });

  it('does not take «already refunded» for a refund of this order', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { orderId, paymentId } = await paidOrder();
    // Somebody has given all of it back in the Dashboard.
    const { id: intentId, amount } = stripe.of(paymentId);
    stripe.refunds.push({
      id: 're_dashboard',
      object: 'refund',
      payment_intent: intentId,
      amount,
      status: 'succeeded',
      metadata: {},
      failure_reason: null,
    });
    expect((await cancel(orderId)).status).toBe(502);
    expect(await stateIn(orderId)).toBe('new/paid');
  });

  it('counts a refund that has failed at once as a refusal', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { orderId } = await paidOrder();
    stripe.refundStatus = 'failed';
    expect((await cancel(orderId)).status).toBe(502);
    expect(await stateIn(orderId)).toBe('new/paid');
    stripe.refundStatus = 'pending';
    // Accepted; the bank takes its time.
    expect((await cancel(orderId)).status).toBe(200);
    expect(stripe.refunds.map(({ status }) => status)).toEqual(['pending', 'failed'].reverse());
  });
});

describe('when nobody knows what Stripe has done', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it.each([
    ['a lost answer', loseAnswers, 1],
    [
      'no connection',
      () => {
        stripe.failure = (call) => (isRefund(call) ? 'offline' : null);
      },
      0,
    ],
    [
      'an error of its server',
      () => {
        stripe.failure = (call) => (isRefund(call) ? { status: 500 } : null);
      },
      0,
    ],
    [
      'a conflict',
      () => {
        stripe.failure = (call) => (isRefund(call) ? { status: 409, code: 'idempotency_key_in_use' } : null);
      },
      0,
    ],
  ])('%s keeps the order locked, and the admin goes on from there', async (_name, breakStripe, made) => {
    const { orderId } = await paidOrder();
    breakStripe();
    const key = crypto.randomUUID();
    expect(await errorOf(await cancel(orderId, { key }))).toBe('502 payment_provider_error');
    expect(await stateIn(orderId)).toBe('new/paid/refunding');
    expect(stripe.refunds).toHaveLength(made);
    expect(await errorOf(await ship(orderId))).toBe('409 refund_in_progress');
    work();
    // Even if Stripe did not remember our key any more.
    stripe.forgetKeys();
    expect((await cancel(orderId, { key })).status).toBe(200);
    expect(stripe.refunds).toHaveLength(1);
    expect(await stateIn(orderId)).toBe('cancelled/refunded');
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
  });

  it('Cron finishes what nobody has come back to', async () => {
    const { orderId, listingId } = await paidOrder();
    loseAnswers();
    expect((await cancel(orderId)).status).toBe(502);
    work();
    stripe.forgetKeys();
    // Somebody may still be waiting for the answer.
    await runCron();
    expect(await stateIn(orderId)).toBe('new/paid/refunding');
    await forgottenFor(orderId, 3);
    await Promise.all([runCron(), runCron()]);
    expect(await stateIn(orderId)).toBe('cancelled/refunded');
    expect(stripe.refunds).toHaveLength(1);
    expect((await listingRow(listingId)).status).toBe('active');
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
    expect(await auditOf(orderId)).toMatchObject([{ actorId: admin.id, action: 'order.cancel' }]);
    expect(news.jobs).toContainEqual({ kind: 'order', orderId, event: 'refunded' });
  });

  it('Cron gives the order back when Stripe turns out to refuse', async () => {
    const { orderId } = await paidOrder();
    stripe.failure = (call) => (isRefund(call) ? 'offline' : null);
    expect((await cancel(orderId)).status).toBe(502);
    work();
    stripe.refundRefusal = 'insufficient_funds';
    await forgottenFor(orderId, 3);
    await runCron();
    expect(await stateIn(orderId)).toBe('new/paid');
    expect(await ledgerOf(prisma, orderId)).toEqual(PAID);
    expect((await ship(orderId)).status).toBe(200);
  });

  it('a failure of ours after the refund is finished later as well', async () => {
    const { orderId } = await paidOrder();
    // Somebody holds the order for longer than the second transaction may wait.
    let release: () => void = () => undefined;
    let holder: Promise<unknown> = Promise.resolve();
    const failing = cancelWith(
      orderId,
      () =>
        new Promise<void>((isLocked) => {
          holder = prisma.$transaction(
            async (tx) => {
              await tx.$executeRaw`select set_config('app.actor', 'system', true)`;
              await tx.$queryRaw`select 1 from public.orders where id = ${orderId}::uuid for update`;
              isLocked();
              await new Promise<void>((resolve) => {
                release = resolve;
              });
            },
            { timeout: 20_000 },
          );
        }),
    );
    await expect(failing).rejects.toThrow();
    release();
    await holder;
    expect(await stateIn(orderId)).toBe('new/paid/refunding');
    expect(stripe.refunds).toHaveLength(1);
    await forgottenFor(orderId, 3);
    await runCron();
    expect(await stateIn(orderId)).toBe('cancelled/refunded');
    expect(stripe.refunds).toHaveLength(1);
    expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...REFUNDED]);
  }, 30_000);
});

describe('everybody at once', () => {
  it('the money goes to the seller or back to the buyer, never both and never twice', async () => {
    for (let round = 0; round < 8; round += 1) {
      const { orderId } = await paidOrder();
      await ship(orderId);
      await shippedDaysAgo(prisma, orderId, 20);
      // A refund needs more steps than the others, so it gets a head start, each time a longer one.
      const refund = cancel(orderId);
      await new Promise((resolve) => setTimeout(resolve, 4 * round));
      const answers = await Promise.all([
        refund,
        confirm(orderId),
        setStatus(orderId, 'delivered'),
        runCron(),
      ]);
      const end = await stateIn(orderId);
      const isRefunded = end === 'cancelled/refunded';
      expect(isRefunded || end === 'delivered/paid').toBe(true);
      expect(await ledgerOf(prisma, orderId)).toEqual([...PAID, ...(isRefunded ? REFUNDED : RELEASED)]);
      expect(stripe.refunds.filter(({ metadata }) => metadata.order_id === orderId)).toHaveLength(
        isRefunded ? 1 : 0,
      );
      expect(
        answers.filter((res) => res instanceof Response && res.status === 200).length,
      ).toBeLessThanOrEqual(1);
      for (const res of answers)
        expect(res instanceof Response ? [200, 409].includes(res.status) : true).toBe(true);
    }
  }, 60_000);
});

describe('news from Stripe about refunds', () => {
  const chargeOf = (paymentId: string) => {
    const { id } = stripe.of(paymentId);
    return stripeEvent('charge.refunded', {
      id: 'ch_1',
      payment_intent: id,
      amount_refunded: stripe.amountRefunded(id),
    });
  };

  it('our own refunds are expected, also partial and unfinished ones; one more is not', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const other = await signedIn(prisma);
    const { paymentId, orderIds } = await paidPurchase(prisma, stripe, buyer, [
      [seller, 2_500],
      [other, 1_000],
    ]);
    const [first = '', second = ''] = orderIds;
    // The event is faster than our second transaction.
    stripe.afterwards = async (call) => {
      if (isRefund(call)) expect((await deliverEvent(chargeOf(paymentId))).status).toBe(200);
    };
    expect((await cancel(first)).status).toBe(200);
    expect((await deliverEvent(chargeOf(paymentId))).status).toBe(200);
    expect(warnings).not.toHaveBeenCalled();
    stripe.refunds.push({
      id: 're_dashboard',
      object: 'refund',
      payment_intent: stripe.of(paymentId).id,
      amount: 100,
      status: 'succeeded',
      metadata: {},
      failure_reason: null,
    });
    expect((await deliverEvent(chargeOf(paymentId))).status).toBe(200);
    expect(warnings.mock.calls.join('\n')).toContain('refund_outside_app');
    expect(await stateIn(second)).toBe('new/paid');
  });

  it('a refund the bank has not taken is in the log and on the event', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { orderId } = await paidOrder();
    expect((await cancel(orderId)).status).toBe(200);
    const id = `evt_${crypto.randomUUID()}`;
    const failed = { ...stripe.refunds[0], status: 'failed', failure_reason: 'expired_or_canceled_card' };
    expect((await deliverEvent(stripeEvent('refund.failed', failed, { id }))).status).toBe(200);
    const logged = errors.mock.calls.join('\n');
    expect(logged).toContain('refund_failed');
    expect(logged).toContain(orderId);
    expect(logged).toContain('expired_or_canceled_card');
    const event = await withSystemContext(prisma, (tx) =>
      tx.stripeEvent.findUniqueOrThrow({ where: { id } }),
    );
    expect(event).toMatchObject({ error: 'refund_failed' });
    expect(event.processedAt).not.toBeNull();
  });
});
