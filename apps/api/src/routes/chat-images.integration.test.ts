import { ApiErrorBody, MessagePage } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertOwnUpload, SENDABLE_MS, UNSENT_IMAGE_TTL_MS } from '../server/chat/images.ts';
import { withRequestContext, withSystemContext } from '../server/db/request-context.ts';
import { POSITION_KEY, removeUnsentImages } from '../server/jobs/chat-images.ts';
import { MAX_UPLOAD_BYTES } from '../server/media/upload.ts';
import { apiJson } from '../test/auth.ts';
import {
  get,
  getMedia,
  imageKeyOf,
  open,
  post,
  send,
  startChat,
  uploadImage,
  type Chat,
} from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing } from '../test/fixtures.ts';
import { EXIF_SECRETS, testJpeg } from '../test/jpeg.ts';
import { signedIn, type Person } from '../test/sellers.ts';

/** plan.md M4.2: whose photo may be sent, who may look at it, and what happens to the rest. */
const prisma = testPrisma(4);
afterAll(() => prisma.$disconnect());

const system = <T>(fn: Parameters<typeof withSystemContext<T>>[1]) => withSystemContext(prisma, fn);

async function errorOf(res: Response) {
  return `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
}
async function mediaStatus(key: string, token?: string) {
  const res = await getMedia(key, token);
  await res.arrayBuffer();
  return res.status;
}

let chat: Chat;
let stranger: Person;
let admin: Person;
beforeAll(async () => {
  [stranger, admin] = await Promise.all([signedIn(prisma), signedIn(prisma, { role: 'admin' })]);
});
beforeEach(async () => {
  chat = await startChat(prisma);
});

describe('POST /conversations/{id}/images', () => {
  it('stores the photo without its metadata, for the uploader’s eyes until it is sent', async () => {
    const res = await uploadImage(chat.id, chat.buyer.token, testJpeg({ exif: true }));
    expect(res.status).toBe(201);
    const { imageKey } = await res.json<{ imageKey: string }>();
    expect(imageKey.startsWith(`chat/${chat.id}/`)).toBe(true);
    const stored = new TextDecoder().decode(await (await env.MEDIA.get(imageKey))?.arrayBuffer());
    for (const secret of EXIF_SECRETS) expect(stored).not.toContain(secret);

    expect(await mediaStatus(imageKey, chat.buyer.token)).toBe(200);
    for (const token of [undefined, chat.seller.token, stranger.token, admin.token]) {
      expect(await mediaStatus(imageKey, token)).toBe(404);
    }
  });

  it('refuses strangers, admins and guests before looking at the body', async () => {
    for (const { token } of [stranger, admin]) {
      expect(await errorOf(await uploadImage(chat.id, token, 'not a photo'))).toBe('404 not_found');
    }
    expect(await errorOf(await uploadImage(chat.id, undefined))).toBe('401 unauthenticated');
    expect((await env.MEDIA.list({ prefix: `chat/${chat.id}/` })).objects).toEqual([]);
  });

  it.each([
    ['something else than a JPEG', () => new TextEncoder().encode('<svg/>'), '415 unsupported_media_type'],
    ['a photo with a side over 1600 px', () => testJpeg({ width: 1601 }), '413 payload_too_large'],
    ['a file over 2 MiB', () => testJpeg({ minBytes: 2 * 1024 * 1024 + 1 }), '413 payload_too_large'],
    ['a request over the limit', () => testJpeg({ minBytes: MAX_UPLOAD_BYTES + 1 }), '413 payload_too_large'],
  ])('refuses %s', async (_, bytes, error) => {
    expect(await errorOf(await uploadImage(chat.id, chat.buyer.token, bytes()))).toBe(error);
    expect((await env.MEDIA.list({ prefix: `chat/${chat.id}/` })).objects).toEqual([]);
  });
});

describe('a message with a photo', () => {
  it('shows it to both participants and nobody else, never cacheable by others', async () => {
    const imageKey = await imageKeyOf(chat.id, chat.buyer.token);
    const message = await send(chat.id, chat.buyer.token, { imageKey, body: 'Takhle vypadá podrážka' });
    expect(message.imageUrl).toContain(encodeURIComponent(imageKey));
    for (const { token } of [chat.buyer, chat.seller]) {
      const res = await getMedia(imageKey, token);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      await res.arrayBuffer();
    }
    for (const token of [undefined, stranger.token, admin.token]) {
      expect(await mediaStatus(imageKey, token)).toBe(404);
    }
  });

  it('takes only a photo its sender has uploaded into this conversation', async () => {
    const other = await startChat(prisma);
    const foreign = await imageKeyOf(other.id, other.buyer.token);
    await send(other.id, other.buyer.token, { imageKey: foreign });
    const { listing } = await createActiveListing(prisma, other.seller.id);
    const second = await open(listing.id, chat.buyer.token);
    const keys = {
      'guessed from a foreign conversation': foreign,
      'a foreign file under the own conversation': foreign.replace(other.id, chat.id),
      'uploaded by the other participant': await imageKeyOf(chat.id, chat.seller.token),
      'own, from another conversation': await imageKeyOf(second.id, chat.buyer.token),
      'never uploaded': `chat/${chat.id}/${crypto.randomUUID()}.jpg`,
      'a photo of a listing': `listings/${chat.listingId}/${crypto.randomUUID()}.jpg`,
      nonsense: '../../users',
    };
    for (const [name, imageKey] of Object.entries(keys)) {
      const res = await post(chat.id, chat.buyer.token, { imageKey });
      expect(await errorOf(res), name).toBe('400 validation_failed');
    }
    expect(await system((tx) => tx.message.count({ where: { conversationId: chat.id } }))).toBe(0);
    // A stranger does not even learn that much.
    expect(await errorOf(await post(other.id, chat.buyer.token, { imageKey: foreign }))).toBe(
      '404 not_found',
    );
  });

  it('is refused by the database as well', async () => {
    const other = await startChat(prisma);
    const foreign = await imageKeyOf(other.id, other.buyer.token);
    const insert = withRequestContext(
      prisma,
      { kind: 'user', userId: chat.buyer.id, role: 'customer' },
      (tx) =>
        tx.message.createMany({
          data: [
            {
              conversationId: chat.id,
              senderId: chat.buyer.id,
              imageUrl: foreign,
              clientMessageId: crypto.randomUUID(),
            },
          ],
        }),
    );
    await expect(insert).rejects.toThrow(/messages_image_key_ck/);
  });

  it('sends one photo once, and repeats the answer to a repeated request', async () => {
    const imageKey = await imageKeyOf(chat.id, chat.buyer.token);
    const input = { clientMessageId: crypto.randomUUID(), imageKey };
    const first = await send(chat.id, chat.buyer.token, input);
    // Even after the file would be too old to be sent.
    await env.MEDIA.delete(imageKey);
    expect(await send(chat.id, chat.buyer.token, input, 200)).toEqual(first);

    const again = await imageKeyOf(chat.id, chat.buyer.token);
    await send(chat.id, chat.buyer.token, { imageKey: again });
    expect(await errorOf(await post(chat.id, chat.buyer.token, { imageKey: again }))).toBe(
      '400 validation_failed',
    );
  });

  it('disappears for everybody once it is hidden, admins included', async () => {
    const imageKey = await imageKeyOf(chat.id, chat.seller.token);
    const { id } = await send(chat.id, chat.seller.token, { imageKey });
    await system((tx) => tx.message.update({ where: { id }, data: { reported: true } }));
    expect(await mediaStatus(imageKey, admin.token)).toBe(200);
    await system((tx) => tx.message.update({ where: { id }, data: { hiddenAt: new Date() } }));
    for (const { token } of [chat.seller, chat.buyer, admin]) {
      expect(await mediaStatus(imageKey, token)).toBe(404);
    }
    const page = MessagePage.parse(
      await (await get(`/conversations/${chat.id}/messages`, chat.buyer.token)).json(),
    );
    expect(JSON.stringify(page)).not.toContain(imageKey.slice(-20));
  });

  it('is open to an admin only within five messages of a reported one', async () => {
    const ids: string[] = [];
    const keys: string[] = [];
    // 0 … 12, the reported one in the middle.
    for (let n = 0; n < 13; n += 1) {
      const key = await imageKeyOf(chat.id, chat.seller.token);
      keys.push(key);
      ids.push((await send(chat.id, chat.seller.token, { imageKey: key })).id);
    }
    await system((tx) => tx.message.update({ where: { id: ids[6] ?? '' }, data: { reported: true } }));
    const seen: number[] = [];
    for (const key of keys) seen.push(await mediaStatus(key, admin.token));
    expect(seen).toEqual([404, ...Array<number>(11).fill(200), 404]);
    expect(await mediaStatus(keys[6] ?? '', stranger.token)).toBe(404);
  });
});

describe('photos nobody has sent', () => {
  const deps = { prisma, bucket: env.MEDIA, cache: env.CACHE };
  const inADay = () => new Date(Date.now() + UNSENT_IMAGE_TTL_MS + 60_000);
  const exists = async (key: string) => (await env.MEDIA.head(key)) !== null;

  it('are deleted after a day, while sent ones and those of listings stay', async () => {
    const sent = await imageKeyOf(chat.id, chat.buyer.token);
    await send(chat.id, chat.buyer.token, { imageKey: sent });
    const unsent = await imageKeyOf(chat.id, chat.buyer.token);
    const listingPhoto = `listings/${chat.listingId}/${crypto.randomUUID()}.jpg`;
    await env.MEDIA.put(listingPhoto, 'x');

    await removeUnsentImages(deps);
    expect(await exists(unsent)).toBe(true);
    await removeUnsentImages(deps, inADay());
    expect(await exists(unsent)).toBe(false);
    expect(await exists(sent)).toBe(true);
    expect(await exists(listingPhoto)).toBe(true);
  });

  it('are found page by page over several runs, round and round', async () => {
    await env.CACHE.delete(POSITION_KEY);
    const keys: string[] = [];
    for (let n = 0; n < 5; n += 1) keys.push(await imageKeyOf(chat.id, chat.buyer.token));
    let runs = 0;
    do {
      await removeUnsentImages(deps, inADay(), 2);
      runs += 1;
    } while ((await env.CACHE.get(POSITION_KEY)) !== null && runs < 100);
    expect(runs).toBeGreaterThan(2);
    for (const key of keys) expect(await exists(key)).toBe(false);
  });

  it('can no longer be sent shortly before that, so none disappears under a new message', async () => {
    const key = await imageKeyOf(chat.id, chat.buyer.token);
    const uploaded = (await env.MEDIA.head(key))?.uploaded.getTime() ?? 0;
    const check = (now: number) => assertOwnUpload(env.MEDIA, key, chat.id, chat.buyer.id, now);
    await expect(check(uploaded + SENDABLE_MS - 1)).resolves.toBeUndefined();
    await expect(check(uploaded + SENDABLE_MS)).rejects.toMatchObject({ code: 'validation_failed' });
    expect(SENDABLE_MS).toBeLessThan(UNSENT_IMAGE_TTL_MS);
  });

  it('do not stop the other Cron jobs when the storage fails', async () => {
    const { runJobs } = await import('../server/jobs/run.ts');
    const done: string[] = [];
    await runJobs([
      ['broken', () => Promise.reject(new Error('R2 is away'))],
      ['next', async () => void done.push('next')],
    ]);
    expect(done).toEqual(['next']);
  });
});

it('keeps JSON bodies of the chat small', async () => {
  const res = await apiJson(
    `/conversations/${chat.id}/messages`,
    { clientMessageId: crypto.randomUUID(), body: 'x'.repeat(70_000) },
    { token: chat.buyer.token },
  );
  expect(await errorOf(res)).toBe('413 payload_too_large');
});
