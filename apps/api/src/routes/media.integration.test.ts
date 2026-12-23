import { ApiErrorBody } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { withSystemContext } from '../server/db/request-context.ts';
import { parseMediaKey } from '../server/media/keys.ts';
import { mediaVisibility, visibilityCacheKey } from '../server/media/visibility.ts';
import { DEFAULT_CACHE_CONTROL } from '../server/security/headers.ts';
import { callApi } from '../test/api.ts';
import { randomIp, registerUser } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { addAllPhotos, createActiveListing, createDraft, createProduct } from '../test/fixtures.ts';

/** plan.md M2.4: visibility, IDOR, cache headers and conditional requests of GET /media/{key}. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PUBLIC = 'public, max-age=31536000, immutable';
const PRIVATE = 'private, no-store';

function getMedia(key: string, options: { token?: string; ifNoneMatch?: string } = {}) {
  const headers = new Headers({ 'cf-connecting-ip': randomIp() });
  if (options.token) headers.set('authorization', `Bearer ${options.token}`);
  if (options.ifNoneMatch) headers.set('if-none-match', options.ifNoneMatch);
  return callApi(`/api/v1/media/${encodeURIComponent(key)}`, { headers });
}

async function sha256(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function upload(key: string) {
  await env.MEDIA.put(key, PHOTO, { sha256: await sha256(PHOTO) });
}

async function photoKeyOf(listingId: string): Promise<string> {
  const photo = await withSystemContext(prisma, (tx) =>
    tx.listingPhoto.findFirstOrThrow({ where: { listingId, position: 0 } }),
  );
  return photo.url;
}

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404);
  expect(res.headers.get('cache-control')).toBe(DEFAULT_CACHE_CONTROL);
  expect(ApiErrorBody.parse(await res.json()).error.code).toBe('not_found');
}

describe('GET /media/{key}', () => {
  let seller: { token: string; id: string };
  let stranger: { token: string; id: string };
  let admin: { token: string; id: string };
  let publicKey: string;
  let publicListingId: string;
  let draftKey: string;

  beforeAll(async () => {
    const register = async () => {
      const { token, session } = await registerUser();
      return { token, id: session.user.id };
    };
    [seller, stranger, admin] = await Promise.all([register(), register(), register()]);
    await withSystemContext(prisma, (tx) =>
      tx.user.update({ where: { id: admin.id }, data: { role: 'admin' } }),
    );
    const { listing } = await createActiveListing(prisma, seller.id);
    publicListingId = listing.id;
    publicKey = await photoKeyOf(listing.id);
    const draft = await createDraft(prisma, seller.id);
    await addAllPhotos(prisma, draft.id);
    draftKey = await photoKeyOf(draft.id);
    await upload(publicKey);
    await upload(draftKey);
  });

  it('serves a photo of a published listing to a guest, cacheable for good', async () => {
    const res = await getMedia(publicKey);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PHOTO);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'cache-control': PUBLIC,
      'content-type': 'image/jpeg',
      'content-length': String(PHOTO.length),
      'x-content-type-options': 'nosniff',
      etag: `"${await sha256(PHOTO)}"`,
    });
  });

  it('answers 304 without a body when the ETag matches, and 200 when it does not', async () => {
    const etag = `"${await sha256(PHOTO)}"`;
    for (const ifNoneMatch of [etag, `W/${etag}`, `"other", ${etag}`, '*']) {
      const res = await getMedia(publicKey, { ifNoneMatch });
      expect(res.status, ifNoneMatch).toBe(304);
      expect(await res.text()).toBe('');
      expect(res.headers.get('etag')).toBe(etag);
      expect(res.headers.get('cache-control')).toBe(PUBLIC);
    }
    const changed = await getMedia(publicKey, { ifNoneMatch: '"other"' });
    expect(changed.status).toBe(200);
    await changed.arrayBuffer();
  });

  it('serves a draft photo to its seller and an admin only, never cacheable', async () => {
    for (const token of [seller.token, admin.token]) {
      const res = await getMedia(draftKey, { token });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe(PRIVATE);
      await res.arrayBuffer();
    }
    await expectNotFound(await getMedia(draftKey));
    await expectNotFound(await getMedia(draftKey, { token: stranger.token }));
    await expectNotFound(
      await getMedia(draftKey, { token: stranger.token, ifNoneMatch: `"${await sha256(PHOTO)}"` }),
    );
  });

  it('caches only «public», and shows the photos right after publishing', async () => {
    await env.CACHE.delete(visibilityCacheKey(publicListingId));
    await (await getMedia(publicKey)).arrayBuffer();
    await vi.waitFor(async () => {
      expect(await env.CACHE.get(visibilityCacheKey(publicListingId))).toBe('public');
    });

    const draft = await createDraft(prisma, seller.id);
    await addAllPhotos(prisma, draft.id);
    const key = await photoKeyOf(draft.id);
    await upload(key);
    await expectNotFound(await getMedia(key));
    await (await getMedia(key, { token: seller.token })).arrayBuffer();
    expect(await env.CACHE.get(visibilityCacheKey(draft.id))).toBeNull();
  });

  it('does not remember «public» when the listing is withdrawn while it is being cached', async () => {
    const { listing } = await createActiveListing(prisma, seller.id);
    const key = parseMediaKey(await photoKeyOf(listing.id));
    if (!key) throw new Error('not a media key');
    // The seller's withdrawal, cache delete included, slips in between our read and our write.
    const cache = {
      get: (name: string) => env.CACHE.get(name),
      delete: (name: string) => env.CACHE.delete(name),
      put: async (name: string, value: string, options: KVNamespacePutOptions) => {
        await withSystemContext(prisma, (tx) =>
          tx.listing.update({ where: { id: listing.id }, data: { status: 'withdrawn' } }),
        );
        await env.CACHE.put(name, value, options);
      },
    } as unknown as KVNamespace;
    const deferred: Promise<unknown>[] = [];
    const deps = {
      prisma,
      cache,
      bucket: env.MEDIA,
      defer: (work: Promise<unknown>) => void deferred.push(work),
    };
    await mediaVisibility(deps, { kind: 'anonymous' }, key);
    await Promise.all(deferred);
    expect(await env.CACHE.get(visibilityCacheKey(listing.id))).toBeNull();
  });

  it('answers 404 when R2 has no object, as for the seed listings', async () => {
    const { listing } = await createActiveListing(prisma, seller.id);
    await expectNotFound(await getMedia(await photoKeyOf(listing.id)));
  });

  it('serves model photos to everyone and no photo of a chat that does not exist', async () => {
    const product = await createProduct(prisma);
    const productKey = `products/${product.id}/${crypto.randomUUID()}.webp`;
    await upload(productKey);
    const res = await getMedia(productKey);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    await res.arrayBuffer();

    const chatKey = `chat/${crypto.randomUUID()}/${crypto.randomUUID()}.jpg`;
    await upload(chatKey);
    await expectNotFound(await getMedia(chatKey));
    await expectNotFound(await getMedia(chatKey, { token: admin.token }));
  });

  it('never serves an object outside the key pattern', async () => {
    const secretKey = 'backups/users.jpg';
    await upload(secretKey);
    for (const key of [secretKey, `../${secretKey}`, `listings/../${secretKey}`, `${publicKey}/`, '%', '']) {
      await expectNotFound(await getMedia(key, { token: admin.token }));
    }
    await expectNotFound(await callApi('/api/v1/media/%E0%A4%A'));
    await expectNotFound(await callApi(`/api/v1/media/${publicKey}`));
  });
});
