import { ApiErrorBody, ListingDetail, MyListingsPage } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { callApi, queryString } from '../test/api.ts';
import { apiJson, randomIp } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import {
  addAllPhotos,
  createActiveListing,
  createDraft,
  createMarketplace,
  createProduct,
} from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';

/** plan.md M3.1: drafts, edits by status, versions, deleting, and nobody touching anyone else's listing. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

async function errorOf(res: Response) {
  return { status: res.status, code: ApiErrorBody.parse(await res.json()).error.code };
}

async function detailOf(res: Response, method: string, path: string, status: number) {
  expect(res.status).toBe(status);
  const body: unknown = await res.json();
  expect(validateAgainst(responseSchemaPointer(method, path, status), body)).toEqual([]);
  return ListingDetail.parse(body);
}

const create = (body: unknown, token?: string) =>
  apiJson('/listings', body, token === undefined ? {} : { token });

function patch(id: string, body: unknown, token: string, ifMatch?: string) {
  return callApi(`/api/v1/listings/${id}`, {
    method: 'PATCH',
    headers: {
      'cf-connecting-ip': randomIp(),
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...(ifMatch === undefined ? {} : { 'if-match': ifMatch }),
    },
    body: JSON.stringify(body),
  });
}

const remove = (id: string, token?: string) =>
  apiJson(`/listings/${id}`, undefined, { method: 'DELETE', ...(token === undefined ? {} : { token }) });

const rowOf = (id: string) =>
  withSystemContext(prisma, (tx) => tx.listing.findUnique({ where: { id }, include: { photos: true } }));

let seller: Person;
let stranger: Person;
let admin: Person;
beforeAll(async () => {
  [seller, stranger, admin] = await Promise.all([
    signedIn(prisma),
    signedIn(prisma),
    signedIn(prisma, { role: 'admin' }),
  ]);
});

/** Moves a complete listing with photos along § 6.1 to `status`. */
async function listingIn(status: 'draft' | 'checking' | 'active' | 'rejected' | 'withdrawn') {
  if (status === 'active' || status === 'withdrawn') {
    const { listing } = await createActiveListing(prisma, seller.id);
    if (status === 'withdrawn') {
      await withSystemContext(prisma, (tx) =>
        tx.listing.update({ where: { id: listing.id }, data: { status } }),
      );
    }
    return listing.id;
  }
  const draft = await createDraft(prisma, seller.id);
  if (status !== 'draft') {
    await addAllPhotos(prisma, draft.id);
    await withSystemContext(prisma, async (tx) => {
      await tx.listing.update({ where: { id: draft.id }, data: { status: 'checking' } });
      if (status === 'rejected') await tx.listing.update({ where: { id: draft.id }, data: { status } });
    });
  }
  return draft.id;
}

describe('POST /listings', () => {
  it('creates a draft from the model alone', async () => {
    const product = await createProduct(prisma);
    const res = await create({ productId: product.id }, seller.token);
    expect(await detailOf(res, 'post', '/listings', 201)).toMatchObject({
      status: 'draft',
      isOwn: true,
      saleType: 'fixed',
      sizeEu: null,
      condition: null,
      priceCzk: null,
      description: null,
      photos: [],
      version: 1,
    });
  });

  it('takes the other fields at once, and stores a blank description as none', async () => {
    const product = await createProduct(prisma);
    const input = { productId: product.id, sizeEu: 42.5, condition: 'used', priceCzk: 2_300 };
    const res = await create({ ...input, description: ' \u0000 ' }, seller.token);
    expect(await detailOf(res, 'post', '/listings', 201)).toMatchObject({
      sizeEu: 42.5,
      condition: 'used',
      priceCzk: 2_300,
      description: null,
    });
  });

  it.each([
    ['no model', {}],
    ['a model that is no id', { productId: 'dunk' }],
    ['a size between steps', { sizeEu: 42.3 }],
    ['a size outside the range', { sizeEu: 15.5 }],
    ['a price below 100', { priceCzk: 99 }],
    ['a price above 500 000', { priceCzk: 500_001 }],
    ['a price with haléře', { priceCzk: 199.5 }],
    ['a description over 1000 characters', { description: 'x'.repeat(1001) }],
    ['an auction', { saleType: 'auction' }],
    ['a status', { status: 'active' }],
    ['a seller', { sellerId: crypto.randomUUID() }],
  ])('refuses %s', async (name, fields) => {
    const product = await createProduct(prisma);
    const body = name === 'no model' ? fields : { productId: product.id, ...fields };
    expect(await errorOf(await create(body, seller.token))).toEqual({
      status: 400,
      code: 'validation_failed',
    });
  });

  it('refuses an archived model with 422 and an unknown one with 400', async () => {
    const archived = await createProduct(prisma, { isArchived: true });
    expect(await errorOf(await create({ productId: archived.id }, seller.token))).toEqual({
      status: 422,
      code: 'product_archived',
    });
    expect((await create({ productId: crypto.randomUUID() }, seller.token)).status).toBe(400);
  });

  it('needs a session and a confirmed e-mail', async () => {
    const { id: productId } = await createProduct(prisma);
    expect(await errorOf(await create({ productId }))).toEqual({ status: 401, code: 'unauthenticated' });
    const unverified = await signedIn(prisma, { emailVerified: false });
    expect(await errorOf(await create({ productId }, unverified.token))).toEqual({
      status: 403,
      code: 'email_not_verified',
    });
  });
});

describe('PATCH /listings/{listingId}', () => {
  it('changes any field of a draft and raises the version', async () => {
    const id = await listingIn('draft');
    const product = await createProduct(prisma);
    const change = {
      productId: product.id,
      sizeEu: 44,
      condition: 'new',
      priceCzk: 4_000,
      description: 'Nové.',
    };
    const body = await detailOf(
      await patch(id, change, seller.token, '"1"'),
      'patch',
      '/listings/{listingId}',
      200,
    );
    expect(body).toMatchObject({
      sizeEu: 44,
      condition: 'new',
      priceCzk: 4_000,
      description: 'Nové.',
      version: 2,
      product: { id: product.id },
    });
    expect((await patch(id, { description: null }, seller.token, '2')).status).toBe(200);
    expect(await rowOf(id)).toMatchObject({ description: null, version: 3 });
  });

  it('changes only price and description of a published listing, without a new check', async () => {
    const id = await listingIn('active');
    const res = await patch(id, { priceCzk: 3_100, description: 'Sleva.' }, seller.token);
    expect(await detailOf(res, 'patch', '/listings/{listingId}', 200)).toMatchObject({
      status: 'active',
      priceCzk: 3_100,
      description: 'Sleva.',
    });
    const { id: productId } = await createProduct(prisma);
    for (const change of [
      { sizeEu: 44 },
      { condition: 'new' },
      { productId },
      { priceCzk: 200, sizeEu: 44 },
    ]) {
      expect(await errorOf(await patch(id, change, seller.token))).toEqual({
        status: 409,
        code: 'invalid_state',
      });
    }
    expect(await rowOf(id)).toMatchObject({ priceCzk: 3_100, version: 2 });
  });

  it.each(['checking', 'rejected', 'withdrawn'] as const)('changes nothing in %s', async (status) => {
    const id = await listingIn(status);
    expect(await errorOf(await patch(id, { priceCzk: 3_100 }, seller.token))).toEqual({
      status: 409,
      code: 'invalid_state',
    });
  });

  it('keeps the price while someone is paying', async () => {
    const { listing, payment } = await createMarketplace(prisma);
    await withSystemContext(prisma, (tx) =>
      tx.listing.update({
        where: { id: listing.id },
        data: {
          sellerId: seller.id,
          reservedPaymentId: payment.id,
          reservedUntil: new Date(Date.now() + 60_000),
        },
      }),
    );
    expect(await errorOf(await patch(listing.id, { priceCzk: 9_000 }, seller.token))).toEqual({
      status: 409,
      code: 'reserved',
    });
  });

  it('answers 409 version_conflict to a stale If-Match and changes nothing', async () => {
    const id = await listingIn('draft');
    expect((await patch(id, { priceCzk: 1_000 }, seller.token, '"1"')).status).toBe(200);
    expect(await errorOf(await patch(id, { priceCzk: 2_000 }, seller.token, '"1"'))).toEqual({
      status: 409,
      code: 'version_conflict',
    });
    expect(await rowOf(id)).toMatchObject({ priceCzk: 1_000, version: 2 });
    expect((await patch(id, { priceCzk: 2_000 }, seller.token, 'latest')).status).toBe(400);
  });

  it('lets one of two concurrent edits of the same version through', async () => {
    const id = await listingIn('draft');
    const results = await Promise.all(
      [1_000, 2_000, 3_000].map((priceCzk) => patch(id, { priceCzk }, seller.token, '"1"')),
    );
    expect(results.map((res) => res.status).sort()).toEqual([200, 409, 409]);
    expect(await rowOf(id)).toMatchObject({ version: 2 });
  });

  it('refuses an empty change, unknown fields and an archived model', async () => {
    const id = await listingIn('draft');
    const archived = await createProduct(prisma, { isArchived: true });
    for (const change of [{}, { status: 'active' }, { version: 9 }, { productId: archived.id }]) {
      expect((await patch(id, change, seller.token)).status).toBe(400);
    }
  });
});

describe('DELETE /listings/{listingId}', () => {
  it.each(['draft', 'rejected', 'withdrawn'] as const)(
    'deletes a listing in %s with its photos',
    async (status) => {
      const id = await listingIn(status);
      const key = `listings/${id}/${crypto.randomUUID()}.jpg`;
      await env.MEDIA.put(key, 'photo');
      const res = await remove(id, seller.token);
      expect(res.status).toBe(204);
      expect(await rowOf(id)).toBeNull();
      await vi.waitFor(async () => {
        expect(await env.MEDIA.head(key)).toBeNull();
      });
    },
  );

  it.each(['checking', 'active'] as const)('refuses in %s', async (status) => {
    const id = await listingIn(status);
    expect(await errorOf(await remove(id, seller.token))).toEqual({ status: 409, code: 'invalid_state' });
    expect(await rowOf(id)).not.toBeNull();
  });

  it('refuses a withdrawn listing that has an order', async () => {
    const { listing } = await createMarketplace(prisma);
    await withSystemContext(prisma, (tx) =>
      tx.listing.update({ where: { id: listing.id }, data: { sellerId: seller.id, status: 'withdrawn' } }),
    );
    expect(await errorOf(await remove(listing.id, seller.token))).toEqual({
      status: 409,
      code: 'invalid_state',
    });
    expect(await rowOf(listing.id)).not.toBeNull();
  });
});

describe("someone else's listing", () => {
  it('is a 404 for every change, for a stranger and an admin alike, also when it is public', async () => {
    for (const id of [
      await listingIn('draft'),
      await listingIn('active'),
      crypto.randomUUID(),
      'not-an-id',
    ]) {
      for (const { token } of [stranger, admin]) {
        expect(await errorOf(await patch(id, { priceCzk: 500 }, token))).toEqual({
          status: 404,
          code: 'not_found',
        });
        expect(await errorOf(await remove(id, token))).toEqual({ status: 404, code: 'not_found' });
      }
      expect((await remove(id)).status).toBe(401);
    }
  });
});

describe('GET /me/listings', () => {
  const mine = async (token: string, params: Record<string, string | string[]> = {}) => {
    const res = await apiJson(`/me/listings?${queryString(params)}`, undefined, { token });
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('get', '/me/listings', 200), body)).toEqual([]);
    return MyListingsPage.parse(body);
  };

  it('lists only my listings, newest first, page by page without gaps or repeats', async () => {
    const me = await signedIn(prisma);
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) ids.unshift((await createDraft(prisma, me.id)).id);
    await createDraft(prisma, stranger.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: MyListingsPage = await mine(me.token, { limit: '2', ...(cursor ? { cursor } : {}) });
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(ids);
  });

  it('filters by one or more statuses', async () => {
    const me = await signedIn(prisma);
    const draft = await createDraft(prisma, me.id);
    const { listing } = await createActiveListing(prisma, me.id);
    expect((await mine(me.token, { status: 'draft' })).items.map((item) => item.id)).toEqual([draft.id]);
    expect((await mine(me.token, { status: ['draft', 'active'] })).items).toHaveLength(2);
    const [active] = (await mine(me.token, { status: 'active' })).items;
    expect(active).toMatchObject({ id: listing.id, aiConditionScore: 9, aiCheckStatus: 'completed' });
    expect(active?.thumbUrl).toContain('/api/v1/media/listings%2F');
  });

  it('counts all my listings by status and the photos of each, whatever the filter and page', async () => {
    const me = await signedIn(prisma);
    const none = { draft: 0, checking: 0, active: 0, sold: 0, rejected: 0, withdrawn: 0 };
    expect(await mine(me.token)).toEqual({ items: [], nextCursor: null, counts: none });

    await createDraft(prisma, me.id);
    await createDraft(prisma, me.id);
    await createActiveListing(prisma, me.id);
    await createActiveListing(prisma, stranger.id);
    const counts = { ...none, draft: 2, active: 1 };
    const drafts = await mine(me.token, { status: 'draft', limit: '1' });
    expect(drafts.counts).toEqual(counts);
    expect(drafts.items.map((item) => item.photosCount)).toEqual([0]);
    const next = await mine(me.token, { status: 'draft', limit: '1', cursor: drafts.nextCursor ?? '' });
    expect(next.counts).toEqual(counts);
    expect((await mine(me.token, { status: 'active' })).items[0]?.photosCount).toBe(6);
    expect(await mine(me.token, { status: 'sold' })).toMatchObject({ items: [], counts });
  });

  it('refuses an unknown status, a foreign cursor and a guest', async () => {
    const query = (value: string) => apiJson(`/me/listings?${value}`, undefined, { token: seller.token });
    expect((await query('status=deleted')).status).toBe(400);
    expect((await query('cursor=abc')).status).toBe(400);
    expect((await apiJson('/me/listings')).status).toBe(401);
  });
});
