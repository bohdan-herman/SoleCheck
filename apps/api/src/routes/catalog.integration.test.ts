import { ApiErrorBody, Facets, Product, ProductPage } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { getFacets } from '../server/catalog/facets.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { CATALOG_CACHE_CONTROL } from '../server/security/headers.ts';
import { apiJson, registerUser } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing, createDraft, createProduct, createUser } from '../test/fixtures.ts';

/** plan.md M2.2: catalogue search, pagination, archived models and the facets cache. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

/** The database is shared by all tests: a brand of its own keeps each group to its own rows. */
const uniqueBrand = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`;

const query = (params: Record<string, string | string[]>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) search.append(key, item);
  }
  return search.toString();
};

async function products(params: Record<string, string | string[]>, token?: string) {
  const res = await apiJson(`/products?${query(params)}`, undefined, token ? { token } : {});
  expect(res.status).toBe(200);
  const body: unknown = await res.json();
  expect(validateAgainst(responseSchemaPointer('get', '/products', 200), body)).toEqual([]);
  return ProductPage.parse(body);
}

async function expectInvalid(path: string) {
  const res = await apiJson(path);
  expect(res.status, path).toBe(400);
  expect(ApiErrorBody.parse(await res.json()).error.code).toBe('validation_failed');
}

async function adminToken() {
  const { token, session } = await registerUser();
  await withSystemContext(prisma, (tx) =>
    tx.user.update({ where: { id: session.user.id }, data: { role: 'admin' } }),
  );
  return token;
}

describe('GET /products', () => {
  const brand = uniqueBrand('Nike');
  const other = uniqueBrand('Puma');
  let panda: { id: string; sku: string };
  let fog: { id: string };
  let archived: { id: string };

  beforeAll(async () => {
    panda = await createProduct(prisma, {
      brand,
      colorway: 'White Black (Panda)',
      sku: `DD1391-${brand.slice(5)}`,
    });
    fog = await createProduct(prisma, { brand, colorway: 'Grey Fog', releaseDate: new Date('2021-11-01') });
    await createProduct(prisma, { brand, model: "Air Force 1 '07", colorway: '100% Cotton_White' });
    await createProduct(prisma, { brand: other, model: 'Suede' });
    archived = await createProduct(prisma, { brand, colorway: 'Old Panda', isArchived: true });
    const seller = await createUser(prisma);
    await createActiveListing(prisma, seller.id, { productId: fog.id });
    await createActiveListing(prisma, seller.id, { productId: fog.id });
    await createActiveListing(prisma, seller.id, { productId: panda.id });
    await createDraft(prisma, seller.id, { productId: panda.id });
  });

  it('finds «dunk panda» and the SKU without its suffix, in any letter case', async () => {
    expect((await products({ q: 'dunk panda', brand })).items.map((p) => p.id)).toEqual([panda.id]);
    expect((await products({ q: 'PANDA  nike', brand })).items.map((p) => p.id)).toEqual([panda.id]);
    expect((await products({ q: 'DD1391', brand })).items.map((p) => p.sku)).toEqual([panda.sku]);
  });

  it('treats %, _ and quotes in the search as text, and the iOS apostrophe as an ordinary one', async () => {
    expect((await products({ q: '100% cotton_', brand })).items).toHaveLength(1);
    expect((await products({ q: '%%', brand })).items).toHaveLength(0);
    expect((await products({ q: 'nike_dunk', brand })).items).toHaveLength(0);
    expect((await products({ q: 'force ’07', brand })).items).toHaveLength(1);
    expect((await products({ q: "x' or 1=1 --", brand })).items).toHaveLength(0);
  });

  it('filters by several brands', async () => {
    const { items } = await products({ brand: [brand, other] });
    expect(new Set(items.map((p) => p.brand))).toEqual(new Set([brand, other]));
    expect(items).toHaveLength(4);
  });

  it('orders `popular` by active listings and counts only those', async () => {
    const { items } = await products({ brand, sort: 'popular' });
    expect(items.map((p) => p.activeListingsCount)).toEqual([2, 1, 0]);
    expect(items[0]?.id).toBe(fog.id);
    expect(items[0]?.releaseDate).toBe('2021-11-01');
  });

  it.each(['name', 'popular'])('pages through sort=%s without gaps or repeats', async (sort) => {
    const all = (await products({ brand: [brand, other], sort })).items.map((p) => p.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: ProductPage = await products({
        brand: [other, brand],
        sort,
        limit: '1',
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.items.map((p) => p.id));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual(all);
  });

  it('refuses a cursor of another query, a forged one and garbage', async () => {
    const { nextCursor } = await products({ brand, limit: '1' });
    const valid = encodeURIComponent(nextCursor ?? '');
    await expectInvalid(`/products?${query({ brand: other, limit: '1' })}&cursor=${valid}`);
    await expectInvalid(`/products?${query({ brand, limit: '1', sort: 'popular' })}&cursor=${valid}`);
    await expectInvalid(`/products?${query({ brand })}&cursor=garbage`);
    const { f } = JSON.parse(atob((nextCursor ?? '').replaceAll('-', '+').replaceAll('_', '/'))) as {
      f: string;
    };
    const forged = btoa(JSON.stringify({ f, p: { brand: 1, model: null, id: "' or true --" } }));
    await expectInvalid(`/products?${query({ brand, limit: '1', cursor: forged })}`);
  });

  it('validates lengths, counts and repeated scalars', async () => {
    await expectInvalid('/products?q=a');
    await expectInvalid(`/products?q=${'a'.repeat(81)}`);
    await expectInvalid(`/products?brand=${'a'.repeat(51)}`);
    await expectInvalid(`/products?${query({ brand: Array.from({ length: 21 }, (_, i) => `b${i}`) })}`);
    await expectInvalid('/products?limit=51');
    await expectInvalid('/products?sort=name&sort=popular');
    await expectInvalid('/products?includeArchived=1');
  });

  it('shows archived models to an admin only, and only on request', async () => {
    const admin = await adminToken();
    const customer = (await registerUser()).token;
    const ids = async (token?: string) =>
      (await products({ brand, includeArchived: 'true' }, token)).items.map((p) => p.id);
    expect(await ids()).not.toContain(archived.id);
    expect(await ids(customer)).not.toContain(archived.id);
    expect(await ids(admin)).toContain(archived.id);
    expect((await products({ brand }, admin)).items.map((p) => p.id)).not.toContain(archived.id);

    expect((await apiJson(`/products/${archived.id}`)).status).toBe(404);
    expect((await apiJson(`/products/${archived.id}`, undefined, { token: customer })).status).toBe(404);
    expect((await apiJson(`/products/${archived.id}`, undefined, { token: admin })).status).toBe(200);
  });

  it('treats an invalid token as a guest', async () => {
    const res = await apiJson(`/products?${query({ brand })}`, undefined, { token: 'not-a-token' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(CATALOG_CACHE_CONTROL);
  });
});

describe('GET /products/{productId}', () => {
  it('returns the model by the contract, with a media URL for its R2 key', async () => {
    const product = await createProduct(prisma);
    const key = `products/${product.id}/${crypto.randomUUID()}.jpg`;
    await withSystemContext(prisma, (tx) =>
      tx.product.update({ where: { id: product.id }, data: { imageUrl: key } }),
    );
    const res = await apiJson(`/products/${product.id}`);
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('get', '/products/{productId}', 200), body)).toEqual([]);
    expect(Product.parse(body).imageUrl).toBe(
      `http://localhost:8787/api/v1/media/${encodeURIComponent(key)}`,
    );
  });

  it('answers 404 for a missing id and for something that is no id', async () => {
    for (const id of [crypto.randomUUID(), 'not-a-uuid', "1'--"]) {
      const res = await apiJson(`/products/${encodeURIComponent(id)}`);
      expect(res.status).toBe(404);
      expect(
        validateAgainst(responseSchemaPointer('get', '/products/{productId}', 404), await res.json()),
      ).toEqual([]);
    }
  });
});

describe('GET /catalog/facets', () => {
  const CACHE_KEY = 'facets:v1';

  async function facets() {
    const res = await apiJson('/catalog/facets');
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('get', '/catalog/facets', 200), body)).toEqual([]);
    return Facets.parse(body);
  }

  it('summarises active listings only', async () => {
    const brand = uniqueBrand('Facet');
    const seller = await createUser(prisma);
    const product = await createProduct(prisma, {
      brand,
      primaryColor: 'purple',
      releaseDate: new Date('1971-05-01'),
    });
    await createDraft(prisma, seller.id, { productId: product.id });
    await env.CACHE.delete(CACHE_KEY);
    expect((await facets()).brands.map((b) => b.brand)).not.toContain(brand);

    await createActiveListing(prisma, seller.id, { productId: product.id, sizeEu: 51.5, priceCzk: 499_999 });
    await env.CACHE.delete(CACHE_KEY);
    const fresh = await facets();
    expect(fresh.brands).toContainEqual({ brand, count: 1 });
    expect(fresh.colors.map((c) => c.color)).toContain('purple');
    expect(fresh.price.max).toBe(499_999);
    expect(fresh.sizesEu).toContain(51.5);
    expect([...fresh.sizesEu].sort((a, b) => a - b)).toEqual(fresh.sizesEu);
    expect(fresh.releaseYears.min).toBe(1971);
  });

  it('answers from KV until the entry expires', async () => {
    await env.CACHE.delete(CACHE_KEY);
    const first = await facets();
    await vi.waitFor(async () => {
      expect(await env.CACHE.get(CACHE_KEY)).not.toBeNull();
    });
    const { keys } = await env.CACHE.list({ prefix: CACHE_KEY });
    expect(keys[0]?.expiration).toBeLessThanOrEqual(Math.ceil(Date.now() / 1000) + 60);

    const seller = await createUser(prisma);
    await createActiveListing(prisma, seller.id);
    expect((await facets()).totalActive).toBe(first.totalActive);
    await env.CACHE.delete(CACHE_KEY);
    expect((await facets()).totalActive).toBe(first.totalActive + 1);
  });

  it('computes the answer when KV fails or holds something else', async () => {
    const broken = {
      get: () => Promise.reject(new Error('KV down')),
      put: () => Promise.reject(new Error('KV down')),
    } as unknown as KVNamespace;
    const writes: Promise<unknown>[] = [];
    const value = await getFacets(prisma, broken, (promise) => writes.push(promise));
    await expect(Promise.all(writes)).resolves.toBeDefined();
    expect(value.totalActive).toBeGreaterThan(0);

    await env.CACHE.put(CACHE_KEY, JSON.stringify({ brands: 'old shape' }));
    expect((await facets()).totalActive).toBe(value.totalActive);
    await env.CACHE.delete(CACHE_KEY);
  });
});
