import { ApiErrorBody, CheckoutQuote } from '@solecheck/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withSystemContext } from '../server/db/request-context.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf } from '../test/chat.ts';
import { holdPair } from '../test/checkout.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing, createDraft, createMarketplace, createUser } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';

/** plan.md M5.1: what K1 shows before anybody pays. */
const prisma = testPrisma(4);
let buyer: Person;
let tom: string;
let eva: string;

beforeAll(async () => {
  const people = await Promise.all([signedIn(prisma), createUser(prisma), createUser(prisma)]);
  buyer = people[0];
  [tom, eva] = [people[1].id, people[2].id];
});
afterAll(() => prisma.$disconnect());

const pairOf = async (sellerId: string, priceCzk = 2_500) =>
  (await createActiveListing(prisma, sellerId, { priceCzk })).listing.id;

const ask = (body: unknown, token?: string) =>
  apiJson('/checkout/quote', body, token === undefined ? {} : { token });

async function quote(listingIds: string[], token?: string): Promise<CheckoutQuote> {
  return CheckoutQuote.parse(await bodyOf(await ask({ listingIds }, token), 'post', '/checkout/quote'));
}

const idsOf = ({ groups }: CheckoutQuote) => groups.map(({ listings }) => listings.map(({ id }) => id));

describe('POST /checkout/quote', () => {
  it('splits the cart by sellers with 100 Kč of shipping each, for a guest as well', async () => {
    const [a, b, c] = [await pairOf(tom, 5_890), await pairOf(eva, 1_250), await pairOf(tom, 1_200)];
    const result = await quote([a, b, c]);
    expect(idsOf(result)).toEqual([[a, c], [b]]);
    expect(
      result.groups.map(({ seller, itemsCzk, shippingCzk, totalCzk }) => [
        seller.id,
        itemsCzk,
        shippingCzk,
        totalCzk,
      ]),
    ).toEqual([
      [tom, 7_090, 100, 7_190],
      [eva, 1_250, 100, 1_350],
    ]);
    expect(result).toMatchObject({ itemsCzk: 8_340, shippingCzk: 200, totalCzk: 8_540, unavailable: [] });
  });

  it('leaves out and explains everything that cannot be bought', async () => {
    const ok = await pairOf(tom);
    const own = await pairOf(buyer.id);
    const reserved = await pairOf(tom);
    await holdPair(prisma, reserved, eva);
    const draft = (await createDraft(prisma, tom)).id;
    const withdrawn = await pairOf(tom);
    const market = await createMarketplace(prisma);
    await withSystemContext(prisma, async (tx) => {
      await tx.listing.update({ where: { id: withdrawn }, data: { status: 'withdrawn' } });
      await tx.listing.update({
        where: { id: market.listing.id },
        data: { status: 'sold', soldOrderId: market.order.id },
      });
    });
    const missing = crypto.randomUUID();
    const cart = [own, reserved, draft, withdrawn, market.listing.id, missing, ok];
    const result = await quote(cart, buyer.token);
    expect(idsOf(result)).toEqual([[ok]]);
    expect(result.totalCzk).toBe(2_600);
    expect(result.unavailable).toEqual([
      { listingId: own, reason: 'own_listing' },
      { listingId: reserved, reason: 'reserved' },
      { listingId: draft, reason: 'not_found' },
      { listingId: withdrawn, reason: 'not_found' },
      { listingId: market.listing.id, reason: 'sold' },
      { listingId: missing, reason: 'not_found' },
    ]);
  });

  it('is all zeros when nothing is left', async () => {
    const missing = crypto.randomUUID();
    expect(await quote([missing])).toEqual({
      groups: [],
      unavailable: [{ listingId: missing, reason: 'not_found' }],
      itemsCzk: 0,
      shippingCzk: 0,
      totalCzk: 0,
    });
  });

  it("does not take the buyer's own unfinished checkout for somebody else's", async () => {
    const [waiting, paying] = [await pairOf(tom), await pairOf(tom)];
    await holdPair(prisma, waiting, buyer.id);
    await holdPair(prisma, paying, buyer.id, { status: 'processing' });
    const mine = await quote([waiting, paying], buyer.token);
    expect(idsOf(mine)).toEqual([[waiting]]);
    expect(mine.groups[0]?.listings[0]?.isReserved).toBe(false);
    // Stripe is working on this one: another payment for the same pair would be a second one.
    expect(mine.unavailable).toEqual([{ listingId: paying, reason: 'reserved' }]);

    const guest = await quote([waiting]);
    expect(guest.unavailable).toEqual([{ listingId: waiting, reason: 'reserved' }]);
  });

  it('counts a pair again as soon as its reservation has run out', async () => {
    const id = await pairOf(tom);
    await holdPair(prisma, id, eva, { minutes: -1 });
    expect(idsOf(await quote([id]))).toEqual([[id]]);
  });

  it('reserves nothing', async () => {
    const id = await pairOf(tom);
    await quote([id], buyer.token);
    const row = await withSystemContext(prisma, (tx) => tx.listing.findUniqueOrThrow({ where: { id } }));
    expect(row).toMatchObject({ reservedPaymentId: null, reservedUntil: null, version: 1 });
  });

  it.each([
    ['nothing', () => ({ listingIds: [] })],
    [
      'the same pair twice',
      () => {
        const id = crypto.randomUUID();
        return { listingIds: [id, id] };
      },
    ],
    ['21 pairs', () => ({ listingIds: Array.from({ length: 21 }, () => crypto.randomUUID()) })],
    ['something that is no id', () => ({ listingIds: ["' or 1=1"] })],
    ['a price of its own', () => ({ listingIds: [crypto.randomUUID()], totalCzk: 1 })],
  ])('refuses %s', async (_name, body) => {
    const res = await ask(body());
    expect(res.status).toBe(400);
    expect(ApiErrorBody.parse(await res.json()).error.code).toBe('validation_failed');
  });
});
