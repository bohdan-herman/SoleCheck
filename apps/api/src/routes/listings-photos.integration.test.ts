import { ApiErrorBody, ListingPhoto } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { saveListingPhoto } from '../server/listings/photos.ts';
import { cleanJpeg } from '../server/media/jpeg.ts';
import { MAX_UPLOAD_BYTES } from '../server/media/upload.ts';
import { callApi } from '../test/api.ts';
import { randomIp, withinOneMinute } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { addAllPhotos, createActiveListing, createDraft } from '../test/fixtures.ts';
import { EXIF_SECRETS, testJpeg } from '../test/jpeg.ts';
import { signedIn, type Person } from '../test/sellers.ts';

/** plan.md M3.2: what is stored, what is refused, and that R2 and the database never part visibly. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

const PATH = '/listings/{listingId}/photos/{angle}';
const THUMB = { width: 480, height: 360 };

type Parts = { full?: BlobPart; thumb?: BlobPart; type?: string };

function form({ full = testJpeg(), thumb = testJpeg(THUMB), type = 'image/jpeg' }: Parts = {}): FormData {
  const data = new FormData();
  data.append('full', new File([full], 'full.jpg', { type }));
  data.append('thumb', new File([thumb], 'thumb.jpg', { type }));
  return data;
}

function call(
  method: 'PUT' | 'DELETE',
  id: string,
  angle: string,
  token?: string,
  body?: BodyInit,
  headers = {},
) {
  return callApi(`/api/v1/listings/${id}/photos/${angle}`, {
    method,
    headers: {
      'cf-connecting-ip': randomIp(),
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...headers,
    },
    ...(body === undefined ? {} : { body }),
  });
}

const put = (id: string, angle: string, token?: string, body: BodyInit = form()) =>
  call('PUT', id, angle, token, body);

async function uploaded(res: Response): Promise<ListingPhoto> {
  expect(res.status).toBe(200);
  const body: unknown = await res.json();
  expect(validateAgainst(responseSchemaPointer('put', PATH, 200), body)).toEqual([]);
  return ListingPhoto.parse(body);
}

async function errorOf(res: Response) {
  return `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
}

const rowsOf = (listingId: string) =>
  withSystemContext(prisma, (tx) =>
    tx.listingPhoto.findMany({ where: { listingId }, orderBy: { position: 'asc' } }),
  );

async function objectsOf(listingId: string): Promise<string[]> {
  const { objects } = await env.MEDIA.list({ prefix: `listings/${listingId}/` });
  return objects.map((object) => object.key).sort();
}

/** The invariant behind «no visible broken state»: every row has both of its objects. */
async function expectOnlyWholePhotos(listingId: string) {
  const rows = await rowsOf(listingId);
  await vi.waitFor(async () => {
    expect(await objectsOf(listingId)).toEqual(rows.flatMap((row) => [row.url, row.thumbUrl]).sort());
  });
}

let seller: Person;
let stranger: Person;
beforeAll(async () => {
  [seller, stranger] = await Promise.all([signedIn(prisma), signedIn(prisma)]);
});

/** Each test uploads as somebody new: RL_UPLOAD counts per user. */
async function freshDraft() {
  const person = await signedIn(prisma);
  return { ...person, listingId: (await createDraft(prisma, person.id)).id };
}

describe('PUT /listings/{listingId}/photos/{angle}', () => {
  it('stores both variants without EXIF and describes the full one', async () => {
    const { token, listingId } = await freshDraft();
    const dirty = form({ full: testJpeg({ exif: true }), thumb: testJpeg({ ...THUMB, exif: true }) });
    const photo = await uploaded(await put(listingId, 'label', token, dirty));
    expect(photo).toMatchObject({ angle: 'label', position: 4, width: 1600, height: 1200 });

    const [row] = await rowsOf(listingId);
    expect(row).toMatchObject({
      id: photo.id,
      url: `listings/${listingId}/${photo.id}.jpg`,
      thumbUrl: `listings/${listingId}/${photo.id}_t.jpg`,
    });
    for (const [key, size] of [
      [row?.url, { width: 1600, height: 1200 }],
      [row?.thumbUrl, THUMB],
    ] as const) {
      const object = await env.MEDIA.get(key ?? '');
      const bytes = new Uint8Array((await object?.arrayBuffer()) ?? new ArrayBuffer(0));
      expect(cleanJpeg(bytes)).toEqual({ bytes, ...size });
      const text = new TextDecoder('latin1').decode(bytes);
      for (const secret of [...EXIF_SECRETS, 'Exif']) expect(text).not.toContain(secret);
      expect(object?.httpMetadata?.contentType).toBe('image/jpeg');
      if (key === row?.url) expect(row).toMatchObject({ byteSize: bytes.length });
    }
  });

  it('serves the stored photo to its seller only, with its checksum as the ETag', async () => {
    const { token, listingId } = await freshDraft();
    const photo = await uploaded(await put(listingId, 'side', token));
    const path = photo.url.replace(/^https?:\/\/[^/]+/, '');
    const own = await callApi(path, { headers: { authorization: `Bearer ${token}` } });
    expect(own.status).toBe(200);
    expect(own.headers.get('etag')).toBe(`"${(await rowsOf(listingId))[0]?.sha256}"`);
    await own.arrayBuffer();
    expect((await callApi(path)).status).toBe(404);
  });

  it('replaces the photo of an angle under a new key and removes the old objects', async () => {
    const { token, listingId } = await freshDraft();
    const first = await uploaded(await put(listingId, 'side', token));
    await uploaded(await put(listingId, 'toe', token));
    const second = await uploaded(
      await put(listingId, 'side', token, form({ full: testJpeg({ width: 900 }) })),
    );
    expect(second.id).not.toBe(first.id);
    expect((await rowsOf(listingId)).map((row) => [row.angle, row.width])).toEqual([
      ['side', 900],
      ['toe', 1600],
    ]);
    await expectOnlyWholePhotos(listingId);
  });

  it('keeps exactly one whole photo when the same angle is uploaded several times at once', async () => {
    const { token, listingId } = await freshDraft();
    const results = await Promise.all([1, 2, 3, 4].map(() => put(listingId, 'heel', token)));
    expect(results.map((res) => res.status)).toEqual([200, 200, 200, 200]);
    expect(await rowsOf(listingId)).toHaveLength(1);
    await expectOnlyWholePhotos(listingId);
  });

  it.each([
    ['a PNG called .jpg', { full: Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) }],
    ['a cut-off JPEG', { full: testJpeg().subarray(0, 60) }],
    ['a thumbnail that is no JPEG', { thumb: 'GIF89a' }],
    ['an empty file', { full: '' }],
  ])('answers 415 to %s and stores nothing', async (_name, parts: Parts) => {
    const { token, listingId } = await freshDraft();
    expect(await errorOf(await put(listingId, 'side', token, form(parts)))).toBe(
      '415 unsupported_media_type',
    );
    expect(await rowsOf(listingId)).toEqual([]);
    expect(await objectsOf(listingId)).toEqual([]);
  });

  it('does not care what type the client declares', async () => {
    const { token, listingId } = await freshDraft();
    await uploaded(await put(listingId, 'side', token, form({ type: 'text/html' })));
  });

  it('answers 415 when a part is missing or the body is no multipart', async () => {
    const { token, listingId } = await freshDraft();
    const onlyFull = new FormData();
    onlyFull.append('full', new File([testJpeg()], 'full.jpg'));
    onlyFull.append('thumb', 'not a file');
    expect(await errorOf(await put(listingId, 'side', token, onlyFull))).toBe('415 unsupported_media_type');
    expect(await errorOf(await put(listingId, 'side', token, testJpeg()))).toBe('415 unsupported_media_type');
    expect(await errorOf(await call('PUT', listingId, 'side', token))).toBe('415 unsupported_media_type');
  });

  it.each([
    ['a photo over 2 MiB', { full: testJpeg({ minBytes: 2 * 1024 * 1024 + 1 }) }],
    ['a thumbnail over 300 KiB', { thumb: testJpeg({ ...THUMB, minBytes: 300 * 1024 + 1 }) }],
    ['a photo over 1600 px', { full: testJpeg({ width: 1200, height: 1601 }) }],
    ['a thumbnail over 480 px', { thumb: testJpeg({ width: 481, height: 300 }) }],
  ])('answers 413 to %s', async (_name, parts: Parts) => {
    const { token, listingId } = await freshDraft();
    expect(await errorOf(await put(listingId, 'side', token, form(parts)))).toBe('413 payload_too_large');
    expect(await objectsOf(listingId)).toEqual([]);
  });

  it('accepts exactly 2 MiB', async () => {
    const { token, listingId } = await freshDraft();
    await uploaded(
      await put(listingId, 'side', token, form({ full: testJpeg({ minBytes: 2 * 1024 * 1024 }) })),
    );
  });

  it('refuses a body over the request limit before reading it, with and without Content-Length', async () => {
    const { token, listingId } = await freshDraft();
    let pulled = 0;
    const endless = () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 1;
          controller.enqueue(new Uint8Array(64 * 1024));
        },
      });
    const type = { 'content-type': 'multipart/form-data; boundary=x' };
    const declared = await call('PUT', listingId, 'side', token, endless(), {
      ...type,
      'content-length': String(MAX_UPLOAD_BYTES + 1),
    });
    expect(await errorOf(declared)).toBe('413 payload_too_large');
    expect(pulled).toBeLessThan(10);

    pulled = 0;
    const undeclared = await call('PUT', listingId, 'side', token, endless(), type);
    expect(await errorOf(undeclared)).toBe('413 payload_too_large');
    expect(pulled * 64 * 1024).toBeLessThan(MAX_UPLOAD_BYTES * 1.2);
  });

  it.each(['checking', 'active'] as const)('refuses to touch the photos in %s', async (status) => {
    let listingId: string;
    if (status === 'active') listingId = (await createActiveListing(prisma, seller.id)).listing.id;
    else {
      listingId = (await createDraft(prisma, seller.id)).id;
      await addAllPhotos(prisma, listingId);
      await withSystemContext(prisma, (tx) =>
        tx.listing.update({ where: { id: listingId }, data: { status } }),
      );
    }
    const before = await rowsOf(listingId);
    expect(await errorOf(await put(listingId, 'side', seller.token))).toBe('409 invalid_state');
    expect(await errorOf(await call('DELETE', listingId, 'side', seller.token))).toBe('409 invalid_state');
    expect(await rowsOf(listingId)).toEqual(before);
    expect(await objectsOf(listingId)).toEqual([]);
  });

  it("is a 404 for someone else's draft, an unknown angle and a missing listing; 401 for a guest", async () => {
    const { id } = await createDraft(prisma, seller.id);
    expect(await errorOf(await put(id, 'side', stranger.token))).toBe('404 not_found');
    expect(await errorOf(await call('DELETE', id, 'side', stranger.token))).toBe('404 not_found');
    expect(await errorOf(await put(id, 'front', seller.token))).toBe('404 not_found');
    expect(await errorOf(await put(crypto.randomUUID(), 'side', seller.token))).toBe('404 not_found');
    expect(await errorOf(await put(id, 'side'))).toBe('401 unauthenticated');
    expect(await objectsOf(id)).toEqual([]);
  });

  it('allows 30 uploads a minute', { timeout: 40_000 }, async () => {
    const { token, listingId } = await freshDraft();
    await withinOneMinute();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i += 1) {
      const res = await put(listingId, 'side', token, 'x');
      statuses.push(res.status);
      if (res.status === 429) expect(res.headers.get('retry-after')).toBe('60');
      await res.arrayBuffer();
    }
    expect(statuses.slice(0, 30).every((status) => status === 415)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});

describe('DELETE /listings/{listingId}/photos/{angle}', () => {
  it('removes the photo and both objects; a second time there is nothing', async () => {
    const { token, listingId } = await freshDraft();
    await uploaded(await put(listingId, 'side', token));
    await uploaded(await put(listingId, 'box', token));
    expect((await call('DELETE', listingId, 'box', token)).status).toBe(204);
    expect((await rowsOf(listingId)).map((row) => row.angle)).toEqual(['side']);
    await expectOnlyWholePhotos(listingId);
    expect(await errorOf(await call('DELETE', listingId, 'box', token))).toBe('404 not_found');
  });
});

describe('a failure between R2 and the database', () => {
  const variant = (bytes: Uint8Array<ArrayBuffer>, sha256: string) => ({
    bytes,
    sha256,
    width: 8,
    height: 8,
  });

  async function withPhoto() {
    const { id, token, listingId } = await freshDraft();
    await uploaded(await put(listingId, 'side', token));
    const actor = { kind: 'user', userId: id, role: 'customer' } as const;
    const slot = { sellerId: id, listingId, angle: 'side' } as const;
    return { actor, slot, listingId, before: await rowsOf(listingId) };
  }

  it('keeps the old photo when R2 refuses one of the variants', async () => {
    const { actor, slot, listingId, before } = await withPhoto();
    const good = testJpeg();
    const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', good))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    // R2 checks the checksum, so a wrong one stands for a broken transfer.
    const upload = { full: variant(good, sha256), thumb: variant(good, '0'.repeat(64)) };
    const deps = { prisma, bucket: env.MEDIA, publicApiUrl: 'http://localhost:8787' };
    await expect(saveListingPhoto(deps, actor, slot, upload)).rejects.toThrow();
    expect(await rowsOf(listingId)).toEqual(before);
    await expectOnlyWholePhotos(listingId);
  });

  it('keeps the old photo when the listing leaves the draft during the upload', async () => {
    const { actor, slot, listingId, before } = await withPhoto();
    await withSystemContext(prisma, async (tx) => {
      const angles = ['toe', 'heel', 'sole', 'label', 'box'] as const;
      await tx.listingPhoto.createMany({
        data: angles.map((angle, index) => ({
          listingId,
          angle,
          position: index + 1,
          url: `listings/${listingId}/${crypto.randomUUID()}.jpg`,
          thumbUrl: `listings/${listingId}/${crypto.randomUUID()}_t.jpg`,
          width: 8,
          height: 8,
          byteSize: 1,
          sha256: 'a'.repeat(64),
        })),
      });
      await tx.listing.update({ where: { id: listingId }, data: { status: 'checking' } });
    });
    const objects = await objectsOf(listingId);
    const good = testJpeg();
    const digest = await crypto.subtle.digest('SHA-256', good);
    const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const upload = { full: variant(good, sha256), thumb: variant(good, sha256) };
    const deps = { prisma, bucket: env.MEDIA, publicApiUrl: 'http://localhost:8787' };
    await expect(saveListingPhoto(deps, actor, slot, upload)).rejects.toMatchObject({
      code: 'invalid_state',
    });
    expect((await rowsOf(listingId))[0]).toEqual(before[0]);
    expect(await objectsOf(listingId)).toEqual(objects);
  });
});
