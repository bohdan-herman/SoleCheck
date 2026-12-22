import { ApiErrorBody, ListingPage, type ListingCard } from '@solecheck/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { CATALOG_CACHE_CONTROL } from '../server/security/headers.ts';
import { queryString } from '../test/api.ts';
import { apiJson, registerUser } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import {
  createActiveListing,
  createDraft,
  createMarketplace,
  createProduct,
  createUser,
} from '../test/fixtures.ts';

/** plan.md M2.3: every filter, their combinations, sorting and keyset pages. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

type Params = Record<string, string | string[]>;

async function search(params: Params): Promise<ListingPage> {
  const res = await apiJson(`/listings?${queryString(params)}`);
  expect(res.status).toBe(200);
  const body: unknown = await res.json();
  expect(validateAgainst(responseSchemaPointer('get', '/listings', 200), body)).toEqual([]);
  return ListingPage.parse(body);
}

/** All pages; `between` runs after the first one. */
async function allPages(params: Params, between?: () => Promise<unknown>): Promise<ListingCard[]> {
  const first = await search(params);
  await between?.();
  const items = [...first.items];
  for (let cursor = first.nextCursor; cursor !== null;) {
    const page = await search({ ...params, cursor });
    expect(page.total).toBeNull();
    items.push(...page.items);
    cursor = page.nextCursor;
  }
  return items;
}

/** The database is shared: a word of its own in the model name keeps each group to its own rows. */
const uniqueWord = () => `t${crypto.randomUUID().slice(0, 8)}`;

describe('GET /listings filters', () => {
  const word = uniqueWord();
  /** name → listing id; tests speak in names. */
  const ids = new Map<string, string>();
  const products = new Map<string, string>();
  const names = (page: { items: ListingCard[] }) =>
    page.items.map((item) => [...ids].find(([, id]) => id === item.id)?.[0]).sort();

  beforeAll(async () => {
    const seller = await createUser(prisma);
    const product = async (name: string, data: Parameters<typeof createProduct>[1]) => {
      products.set(name, (await createProduct(prisma, { model: `Model ${word}`, ...data })).id);
    };
    await product('nike', { releaseDate: new Date('2021-03-10'), colorway: 'White Black (Panda)' });
    await product('adidas', {
      brand: 'Adidas',
      primaryColor: 'white',
      category: 'running',
      gender: 'women',
      releaseDate: new Date('2018-12-31'),
    });
    await product('puma', { brand: 'Puma', primaryColor: 'red', category: 'skate', gender: 'men' });
    const listing = async (
      name: string,
      productName: string,
      data: Parameters<typeof createActiveListing>[2],
    ) => {
      const { listing: row } = await createActiveListing(prisma, seller.id, {
        ...data,
        productId: products.get(productName) ?? '',
      });
      ids.set(name, row.id);
    };
    await listing('nike-43', 'nike', { sizeEu: 43, priceCzk: 2_000, aiConditionScore: 9 });
    await listing('nike-41', 'nike', {
      sizeEu: 41.5,
      priceCzk: 3_000,
      condition: 'new',
      aiConditionScore: 10,
    });
    await listing('adidas-43', 'adidas', { sizeEu: 43.5, priceCzk: 4_000, aiConditionScore: 6 });
    await listing('puma-42', 'puma', { sizeEu: 42, priceCzk: 5_000, aiConditionScore: 7 });
    await createDraft(prisma, seller.id, { productId: products.get('nike') ?? '' });
  });

  it.each<[string, Params, string[]]>([
    ['no filter shows active listings only', {}, ['adidas-43', 'nike-41', 'nike-43', 'puma-42']],
    ['brand', { brand: 'Nike' }, ['nike-41', 'nike-43']],
    ['several brands', { brand: ['Adidas', 'Puma'] }, ['adidas-43', 'puma-42']],
    ['sizeEu', { sizeEu: ['43', '42'] }, ['nike-43', 'puma-42']],
    ['size in EU', { size: '41.5', sizeSystem: 'EU' }, ['nike-41']],
    // US 9.5: Nike 43, Adidas women 42, Puma 42.5.
    ['size in US follows each brand', { size: '9.5', sizeSystem: 'US' }, ['nike-43']],
    // US 9: Nike 42.5, Adidas women 41 ⅓, Puma 42; US 10.5: Adidas women 43 ⅓.
    ['several US sizes', { size: ['9', '10.5'], sizeSystem: 'US' }, ['adidas-43', 'puma-42']],
    ['size in UK', { size: '9', sizeSystem: 'UK' }, ['adidas-43']],
    [
      'an EU size between two chart lines is found under its label',
      { size: '8', sizeSystem: 'US' },
      ['nike-41'],
    ],
    ['a size no chart has', { size: '30', sizeSystem: 'US' }, []],
    ['price range, inclusive', { priceMin: '3000', priceMax: '4000' }, ['adidas-43', 'nike-41']],
    ['an impossible price range', { priceMin: '4000', priceMax: '3000' }, []],
    ['condition', { condition: 'new' }, ['nike-41']],
    ['minAiScore', { minAiScore: '9' }, ['nike-41', 'nike-43']],
    ['color', { color: ['white', 'red'] }, ['adidas-43', 'puma-42']],
    ['category', { category: 'running' }, ['adidas-43']],
    ['gender', { gender: ['men', 'women'] }, ['adidas-43', 'puma-42']],
    ['releaseYearMin', { releaseYearMin: '2019' }, ['nike-41', 'nike-43']],
    ['releaseYearMax up to 31 December', { releaseYearMax: '2018' }, ['adidas-43']],
    ['saleType', { saleType: 'fixed', brand: 'Puma' }, ['puma-42']],
    [
      'everything at once',
      {
        brand: ['Nike', 'Puma'],
        size: '9.5',
        sizeSystem: 'US',
        priceMin: '1000',
        priceMax: '2000',
        condition: 'used',
        minAiScore: '8',
        color: 'black',
        category: 'lifestyle',
        gender: 'unisex',
        releaseYearMin: '2021',
        releaseYearMax: '2021',
        saleType: 'fixed',
      },
      ['nike-43'],
    ],
  ])('%s', async (_name, params, expected) => {
    const page = await search({ q: word, ...params });
    expect(names(page)).toEqual(expected);
    expect(page.total).toBe(expected.length);
  });

  it('searches brand, model and colourway together', async () => {
    expect(names(await search({ q: `panda ${word} nike` }))).toEqual(['nike-41', 'nike-43']);
    expect(names(await search({ q: `${word} %` }))).toEqual([]);
  });

  it('filters by catalogue models', async () => {
    const productId = [products.get('puma') ?? '', products.get('adidas') ?? ''];
    expect(names(await search({ productId }))).toEqual(['adidas-43', 'puma-42']);
  });

  it('returns a card by the contract, with a media URL although R2 holds no such photo', async () => {
    const { items } = await search({ q: word, brand: 'Nike', condition: 'used' });
    expect(items[0]).toMatchObject({
      product: { id: products.get('nike'), brand: 'Nike', model: `Model ${word}` },
      sizeEu: 43,
      priceCzk: 2_000,
      status: 'active',
      isReserved: false,
      aiConditionScore: 9,
      aiAuthenticityPct: 97,
    });
    expect(items[0]?.thumbUrl).toMatch(/^http:\/\/localhost:8787\/api\/v1\/media\/listings%2F.+_t\.jpg$/);
  });

  it.each<[string, Params]>([
    ['too many brands', { brand: Array.from({ length: 21 }, (_, i) => `b${i}`) }],
    ['too many models', { productId: Array.from({ length: 21 }, () => crypto.randomUUID()) }],
    ['a model that is no id', { productId: "1' or true --" }],
    ['an unknown colour', { color: 'transparent' }],
    ['a size off the grid', { sizeEu: '42.3' }],
    ['a size out of range', { sizeEu: '53' }],
    ['both ways to give a size', { sizeEu: '42', size: '9' }],
    ['an unknown size system', { size: '9', sizeSystem: 'CM' }],
    ['a negative price', { priceMin: '-1' }],
    ['a price in exponent form', { priceMax: '1e3' }],
    ['an empty number', { minAiScore: '' }],
    ['a score over 10', { minAiScore: '11' }],
    ['a year out of range', { releaseYearMin: '1969' }],
    ['auctions', { saleType: 'auction' }],
    ['an unknown sort', { sort: 'id; drop table listings' }],
    ['a repeated scalar', { condition: ['new', 'used'] }],
    ['a long search', { q: 'a'.repeat(81) }],
    ['a long cursor', { cursor: 'a'.repeat(513) }],
  ])('refuses %s with 400', async (_name, params) => {
    const res = await apiJson(`/listings?${queryString(params)}`);
    expect(res.status).toBe(400);
    expect(ApiErrorBody.parse(await res.json()).error.code).toBe('validation_failed');
  });
});

describe('GET /listings visibility', () => {
  it('shows sold pairs only with includeSold, and a running reservation', async () => {
    const { listing, order, payment } = await createMarketplace(prisma);
    const only = { productId: listing.productId };
    const setReservation = (reservedUntil: Date) =>
      withSystemContext(prisma, (tx) =>
        tx.listing.update({
          where: { id: listing.id },
          data: { reservedPaymentId: payment.id, reservedUntil },
        }),
      );
    await setReservation(new Date(Date.now() + 60_000));
    expect((await search(only)).items[0]?.isReserved).toBe(true);
    await setReservation(new Date(Date.now() - 1_000));
    expect((await search(only)).items[0]?.isReserved).toBe(false);

    await withSystemContext(prisma, (tx) =>
      tx.listing.update({ where: { id: listing.id }, data: { status: 'sold', soldOrderId: order.id } }),
    );
    expect(await search(only)).toEqual({ items: [], nextCursor: null, total: 0 });
    const withSold = await search({ ...only, includeSold: 'true' });
    expect(withSold.items.map((item) => [item.id, item.status, item.isReserved])).toEqual([
      [listing.id, 'sold', false],
    ]);
  });

  it('hides a draft from everyone, its seller included', async () => {
    const { token, session } = await registerUser();
    const draft = await createDraft(prisma, session.user.id);
    for (const caller of [{ token }, {}]) {
      const res = await apiJson(`/listings?productId=${draft.productId}`, undefined, caller);
      expect(res.headers.get('cache-control')).toBe(CATALOG_CACHE_CONTROL);
      expect(ListingPage.parse(await res.json()).items).toEqual([]);
    }
  });
});

describe('GET /listings sorting and pages', () => {
  const word = uniqueWord();
  let sellerId: string;
  let productId: string;
  const published = new Date('2026-01-01T10:00:00.000Z');

  beforeAll(async () => {
    sellerId = (await createUser(prisma)).id;
    productId = (await createProduct(prisma, { model: word })).id;
    // Ties in every sort key, so only the id decides between neighbours.
    for (let i = 0; i < 7; i++) {
      await createActiveListing(prisma, sellerId, {
        productId,
        priceCzk: 1_000 + (i % 3) * 100,
        aiConditionScore: 7 + (i % 2),
        publishedAt: new Date(published.getTime() + (i % 2) * 1_000),
      });
    }
    // Same millisecond, other microseconds: a cursor in milliseconds would skip or repeat them.
    await withSystemContext(
      prisma,
      (tx) => tx.$executeRaw`
        with n as (select id, row_number() over (order by id desc) as i from public.listings where product_id = ${productId}::uuid)
        update public.listings l set published_at = l.published_at + n.i * interval '1 microsecond' from n where n.id = l.id`,
    );
  });

  const keyOf: Record<string, (item: ListingCard) => number> = {
    newest: (item) => -Date.parse(item.publishedAt ?? ''),
    price_asc: (item) => item.priceCzk ?? 0,
    price_desc: (item) => -(item.priceCzk ?? 0),
    ai_desc: (item) => -(item.aiConditionScore ?? 0),
  };

  it.each(Object.keys(keyOf))('%s: pages of 2 give the whole list once, in order', async (sort) => {
    const whole = await search({ q: word, sort });
    const paged = await allPages({ q: word, sort, limit: '2' });
    expect(whole.total).toBe(whole.items.length);
    expect(paged.map((item) => item.id)).toEqual(whole.items.map((item) => item.id));
    const keys = paged.map((item) => keyOf[sort]?.(item) ?? 0);
    expect([...keys].sort((a, b) => a - b)).toEqual(keys);
  });

  it.each(Object.keys(keyOf))(
    '%s: a listing published between two pages causes no repeat and no gap',
    async (sort) => {
      const before = (await search({ q: word, sort, limit: '50' })).items.map((item) => item.id);
      const paged = await allPages({ q: word, sort, limit: '2' }, () =>
        createActiveListing(prisma, sellerId, { productId, priceCzk: 1_050, aiConditionScore: 8 }),
      );
      const seen = paged.map((item) => item.id);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.filter((id) => before.includes(id))).toEqual(before);
    },
  );

  it('puts a pair approved without an AI score last, also across pages', async () => {
    const { listing } = await createActiveListing(prisma, sellerId, { productId });
    await withSystemContext(prisma, (tx) =>
      tx.listing.update({ where: { id: listing.id }, data: { aiConditionScore: null } }),
    );
    const paged = await allPages({ q: word, sort: 'ai_desc', limit: '3' });
    expect(paged.at(-1)?.id).toBe(listing.id);
  });

  it('refuses a cursor of another filter or sort, and a forged position', async () => {
    const { nextCursor } = await search({ q: word, limit: '2' });
    const cursor = nextCursor ?? '';
    const { f } = JSON.parse(atob(cursor.replaceAll('-', '+').replaceAll('_', '/'))) as { f: string };
    const forged = (key: unknown) => btoa(JSON.stringify({ f, p: { key, id: crypto.randomUUID() } }));
    const attempts: Params[] = [
      { q: word, limit: '2', sort: 'price_asc', cursor },
      { q: word, limit: '2', condition: 'used', cursor },
      { q: word, limit: '2', cursor: forged("2026-01-01' or true --") },
      { q: word, limit: '2', cursor: forged('2026-02-31T10:00:00.000000Z') },
      { q: word, limit: '2', cursor: forged(5) },
      { q: word, limit: '2', cursor: 'not a cursor' },
    ];
    for (const params of attempts) {
      const res = await apiJson(`/listings?${queryString(params)}`);
      expect(res.status, JSON.stringify(params)).toBe(400);
    }
  });
});
