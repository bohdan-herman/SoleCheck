import { ApiErrorBody } from '@solecheck/contracts';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { specOperations } from '../../test/openapi.ts';
import { withSystemContext, type Tx } from '../server/db/request-context.ts';
import { RECIPIENT, SHIPPING } from '../test/checkout.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing, createInReview } from '../test/fixtures.ts';
import { decide, ledgerOf, paidPurchase, shippedDaysAgo } from '../test/orders.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { mockStripe, type FakeStripe } from '../test/stripe.ts';
import { askForPayout, balancesOf, BANK_ACCOUNT, earn } from '../test/wallet.ts';

/**
 * architecture.md § 5.16: keys are deleted after a day. A request that comes
 * again after that finds no key, and still must not do its work twice.
 */
const prisma = testPrisma(4);
const system = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);
let stripe: FakeStripe;
let buyer: Person;
let seller: Person;
let admin: Person;

beforeEach(async () => {
  stripe = mockStripe();
  [buyer, seller, admin] = await Promise.all([
    signedIn(prisma),
    signedIn(prisma),
    signedIn(prisma, { role: 'admin' }),
  ]);
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

type Call = {
  path: string;
  token: string;
  body?: unknown;
  /** Status of the first answer. */
  first: number;
  /** The repeated one: the first answer again, or a refusal. */
  again: string;
};

async function paidOrder(): Promise<string> {
  const { orderIds } = await paidPurchase(prisma, stripe, buyer, [[seller, 2_500]]);
  return orderIds[0] ?? '';
}
async function shippedOrder(): Promise<string> {
  const id = await paidOrder();
  await decide(`/orders/${id}/ship`, seller.token);
  await shippedDaysAgo(prisma, id, 1);
  return id;
}
async function payoutId(): Promise<string> {
  await earn(prisma, seller.id, { available: 5_000 });
  const res = await askForPayout(seller, { amountCzk: 1_000, bankAccount: BANK_ACCOUNT });
  return z.object({ id: z.uuid() }).parse(await res.json()).id;
}

const REFUSED = '409 invalid_state';

/** Every operation of api.yaml with an `Idempotency-Key`. */
const CASES: Record<string, () => Promise<Call>> = {
  'post /checkout': async () => {
    const { listing } = await createActiveListing(prisma, seller.id);
    const body = { listingIds: [listing.id], shipping: SHIPPING, recipient: RECIPIENT };
    return { path: '/checkout', token: buyer.token, body, first: 201, again: '201' };
  },
  'post /wallet/payouts': async () => {
    await earn(prisma, seller.id, { available: 5_000 });
    const body = { amountCzk: 1_000, bankAccount: BANK_ACCOUNT };
    return { path: '/wallet/payouts', token: seller.token, body, first: 201, again: '201' };
  },
  'post /orders/{orderId}/ship': async () => ({
    path: `/orders/${await paidOrder()}/ship`,
    token: seller.token,
    first: 200,
    again: REFUSED,
  }),
  'post /orders/{orderId}/confirm-delivery': async () => ({
    path: `/orders/${await shippedOrder()}/confirm-delivery`,
    token: buyer.token,
    first: 200,
    again: REFUSED,
  }),
  'post /admin/orders/{orderId}/status': async () => ({
    path: `/admin/orders/${await shippedOrder()}/status`,
    token: admin.token,
    body: { status: 'delivered', note: 'Test' },
    first: 200,
    again: REFUSED,
  }),
  'post /admin/orders/{orderId}/cancel': async () => ({
    path: `/admin/orders/${await paidOrder()}/cancel`,
    token: admin.token,
    body: { reason: 'Prodejce neodeslal', relistListing: true },
    first: 200,
    again: REFUSED,
  }),
  'post /admin/payouts/{payoutId}/decision': async () => ({
    path: `/admin/payouts/${await payoutId()}/decision`,
    token: admin.token,
    body: { action: 'mark_paid' },
    first: 200,
    again: REFUSED,
  }),
  'post /admin/ai-reviews/{aiCheckId}/decision': async () => ({
    path: `/admin/ai-reviews/${(await createInReview(prisma, seller.id)).check.id}/decision`,
    token: admin.token,
    body: { decision: 'approve' },
    first: 200,
    again: REFUSED,
  }),
};

/** All that could be done twice. */
async function money() {
  const people = [buyer, seller];
  const ids = people.map(({ id }) => id);
  const rows = await system(async (tx) => ({
    payments: await tx.payment.findMany({ where: { buyerId: buyer.id }, orderBy: { id: 'asc' } }),
    orders: await tx.order.findMany({ where: { sellerId: seller.id }, orderBy: { id: 'asc' } }),
    payouts: await tx.payoutRequest.findMany({ where: { userId: { in: ids } }, orderBy: { id: 'asc' } }),
    listings: await tx.listing.findMany({ where: { sellerId: seller.id }, orderBy: { id: 'asc' } }),
  }));
  return {
    ...rows,
    balances: await Promise.all(people.map((person) => balancesOf(prisma, person))),
    ledger: await Promise.all(rows.orders.map(({ id }) => ledgerOf(prisma, id))),
    atStripe: stripe.calls.filter(({ method }) => method === 'POST').length,
  };
}

const answerOf = async (res: Response) =>
  res.ok ? String(res.status) : `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;

const KEY_PARAMETER = { $ref: '#/components/parameters/IdempotencyKey' };
const withKey = specOperations().filter(({ parameters }) =>
  z
    .array(z.unknown())
    .catch([])
    .parse(parameters)
    .some((one) => JSON.stringify(one) === JSON.stringify(KEY_PARAMETER)),
);

describe('a request repeated after its key has been deleted', () => {
  it('is tried with every operation that has one', () => {
    expect(withKey.map(({ method, path }) => `${method} ${path}`).sort()).toEqual(Object.keys(CASES).sort());
  });

  it.each(Object.entries(CASES))('%s moves nothing twice', async (_operation, prepare) => {
    const { path, token, body, first, again } = await prepare();
    const key = crypto.randomUUID();
    const call = () => decide(path, token, { key, body });
    expect((await call()).status).toBe(first);
    const before = await money();
    const { count } = await system((tx) => tx.idempotencyKey.deleteMany({ where: { key } }));
    expect(count).toBe(1);
    expect(await answerOf(await call())).toBe(again);
    expect(await money()).toEqual(before);
  });
});
