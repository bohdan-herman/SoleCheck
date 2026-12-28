import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { imageKeyOf, send, startChat } from '../../test/chat.ts';
import { testPrisma } from '../../test/db.ts';
import { createActiveListing, createProduct, createUser } from '../../test/fixtures.ts';
import { catchLogs } from '../../test/wallet.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { ORPHAN_AFTER_MS } from '../media/storage.ts';
import { findOrphans, removeOrphanedMedia, STATE_KEY, type OrphanLimits } from './orphaned-media.ts';

/**
 * architecture.md § 12. The bucket is this test's own; the database is shared,
 * and the job only reads it.
 */
const prisma = testPrisma(4);
const deps = { prisma, bucket: env.MEDIA, cache: env.CACHE };
const system = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);

/** Everything in the bucket is old by then; whole days later, so that it is another night. */
const inDays = (days: number) => new Date(Date.now() + days * ORPHAN_AFTER_MS + 60_000);
const LIMITS: OrphanLimits = { page: 1000, pagesPerRun: 5, removedPerNight: 1000 };

const put = async (key: string) => {
  await env.MEDIA.put(key, 'x');
  return key;
};
const orphan = (kind = 'listings', suffix = '.jpg') =>
  put(`${kind}/${crypto.randomUUID()}/${crypto.randomUUID()}${suffix}`);
const exists = async (key: string) => (await env.MEDIA.head(key)) !== null;
const all = async () => (await env.MEDIA.list()).objects.map(({ key }) => key);

beforeEach(async () => {
  await env.CACHE.delete(STATE_KEY);
  await env.MEDIA.delete(await all());
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

/** A photo in every place of the database that can hold a key. */
async function used(): Promise<string[]> {
  const { listing } = await createActiveListing(prisma, (await createUser(prisma)).id);
  const photos = await system((tx) => tx.listingPhoto.findMany({ where: { listingId: listing.id } }));
  const { id } = await createProduct(prisma);
  const imageUrl = `products/${id}/${crypto.randomUUID()}.jpg`;
  await system((tx) => tx.product.update({ where: { id }, data: { imageUrl } }));
  const keys = [...photos.flatMap(({ url, thumbUrl }) => [url, thumbUrl]), imageUrl];
  await Promise.all(keys.map(put));
  const chat = await startChat(prisma);
  const sent = await imageKeyOf(chat.id, chat.buyer.token);
  await send(chat.id, chat.buyer.token, { imageKey: sent });
  return [...keys, sent];
}

/** The database after `before` has been called in front of its n-th transaction. */
function interrupted(turn: number, before: () => Promise<unknown>): AppPrismaClient {
  let count = 0;
  return new Proxy(prisma, {
    get: (target, property) => {
      const value: unknown = Reflect.get(target, property);
      if (property !== '$transaction' || typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        count += 1;
        if (count === turn) await before();
        return Reflect.apply(value, target, args) as unknown;
      };
    },
  });
}

describe('what is deleted', () => {
  it('is only what no row points to, a day after it was uploaded', async () => {
    const kept = await used();
    expect(kept).toHaveLength(14);
    const orphans = [
      await orphan(),
      await orphan('listings', '_t.jpg'),
      await orphan('products'),
      await orphan('chat'),
    ];
    await removeOrphanedMedia(deps);
    for (const key of [...kept, ...orphans]) expect(await exists(key), key).toBe(true);

    await removeOrphanedMedia(deps, inDays(1));
    for (const key of orphans) expect(await exists(key), key).toBe(false);
    for (const key of kept) expect(await exists(key), key).toBe(true);
  });

  it('is never an object of a kind we do not know, which is only counted', async () => {
    const id = crypto.randomUUID();
    const unknown = [
      await put('backup/2026.zip'),
      await put(`listings/${id}/notes.txt`),
      await put(`listings/${id}`),
      await put(`avatars/${id}/${id}.jpg`),
      await put('readme'),
    ];
    const logs = catchLogs();
    await removeOrphanedMedia(deps, inDays(1));
    expect((await all()).sort()).toEqual(unknown.sort());
    expect(logs.join('\n')).toContain('"event":"unknown_media_kept","count":5');
    // Counted, not named.
    expect(logs.join('\n')).not.toContain(id);
  });

  it('is not a photo that has got its row at the last moment', async () => {
    const { id } = await createProduct(prisma);
    const key = await put(`products/${id}/${crypto.randomUUID()}.jpg`);
    const other = await orphan();
    const saveRow = () =>
      system((tx) => tx.product.update({ where: { id }, data: { imageUrl: key }, select: { id: true } }));
    await removeOrphanedMedia({ ...deps, prisma: interrupted(2, saveRow) }, inDays(1));
    expect(await exists(key)).toBe(true);
    expect(await exists(other)).toBe(false);
  });
});

describe('when something is wrong', () => {
  it.each([1, 2])('deletes nothing if the database fails (query %s), and comes back to it', async (turn) => {
    const key = await orphan();
    const broken = interrupted(turn, () => Promise.reject(new Error('the database is away')));
    await expect(removeOrphanedMedia({ ...deps, prisma: broken }, inDays(1))).rejects.toThrow('away');
    expect(await exists(key)).toBe(true);
    await removeOrphanedMedia(deps, inDays(1));
    expect(await exists(key)).toBe(false);
  });

  it('deletes nothing if KV does not say how much has been deleted already', async () => {
    const key = await orphan();
    vi.spyOn(env.CACHE, 'get').mockRejectedValue(new Error('KV is away'));
    await expect(removeOrphanedMedia(deps, inDays(1))).rejects.toThrow('away');
    expect(await exists(key)).toBe(true);
  });

  it('calls nothing abandoned without the rights to see everything', async () => {
    const key = `listings/${crypto.randomUUID()}/${crypto.randomUUID()}.jpg`;
    expect(await findOrphans(prisma, [key])).toEqual([key]);
    const powerless = new Proxy(prisma, {
      get: (target, property) => {
        const value: unknown = Reflect.get(target, property);
        if (property !== '$transaction') return value;
        return (fn: (tx: Tx) => Promise<unknown>) =>
          target.$transaction(async (tx) => {
            const answer = fn(
              new Proxy(tx, {
                // The setting of the system context gets lost.
                get: (inner, name) =>
                  name === '$executeRaw' ? () => Promise.resolve(0) : (Reflect.get(inner, name) as unknown),
              }),
            );
            return answer;
          });
      },
    });
    expect(await findOrphans(powerless, [key])).toEqual([]);
  });

  it('stops for the night when there is suddenly too much to delete, and says so', async () => {
    const keys = [];
    for (let n = 0; n < 5; n += 1) keys.push(await orphan());
    const logs = catchLogs();
    const limits = { ...LIMITS, removedPerNight: 2 };
    for (let run = 0; run < 3; run += 1) await removeOrphanedMedia(deps, inDays(1), limits);
    expect(await all()).toHaveLength(3);
    expect(logs.filter((line) => line.includes('orphaned_media_limit'))).toHaveLength(1);
    await removeOrphanedMedia(deps, inDays(2), limits);
    expect(await all()).toHaveLength(1);
    await removeOrphanedMedia(deps, inDays(3), limits);
    expect(await all()).toEqual([]);
  });
});

describe('the way through the bucket', () => {
  it('goes on where the last run stopped, once a night from the beginning to the end', async () => {
    const [kept = ''] = await used();
    for (let n = 0; n < 9; n += 1) await orphan();
    const total = (await all()).length;
    const listed = vi.spyOn(env.MEDIA, 'list');
    const limits = { ...LIMITS, page: 2, pagesPerRun: 2 };
    let runs = 0;
    const isDone = async () => (await env.CACHE.get<{ isDone: boolean }>(STATE_KEY, 'json'))?.isDone;
    do {
      await removeOrphanedMedia(deps, inDays(1), limits);
      runs += 1;
    } while (!(await isDone()) && runs < 100);
    expect(runs).toBe(Math.ceil(total / 4));
    expect(await all()).toHaveLength(total - 9);
    expect(await exists(kept)).toBe(true);

    listed.mockClear();
    await removeOrphanedMedia(deps, inDays(1), limits);
    expect(listed).not.toHaveBeenCalled();
    await removeOrphanedMedia(deps, inDays(2), limits);
    expect(listed.mock.calls[0]?.[0]).not.toHaveProperty('startAfter');
  });

  it('finishes the next night what one night was not enough for', async () => {
    const keys = [];
    for (let n = 0; n < 6; n += 1) keys.push(await orphan());
    const limits = { ...LIMITS, page: 2, pagesPerRun: 1 };
    await removeOrphanedMedia(deps, inDays(1), limits);
    await removeOrphanedMedia(deps, inDays(2), limits);
    await removeOrphanedMedia(deps, inDays(3), limits);
    expect(await all()).toEqual([]);
  });

  it('is safe for two runs at once', async () => {
    const [kept = ''] = await used();
    const key = await orphan();
    await Promise.all([1, 2, 3].map(() => removeOrphanedMedia(deps, inDays(1))));
    expect(await exists(key)).toBe(false);
    expect(await exists(kept)).toBe(true);
  });
});
