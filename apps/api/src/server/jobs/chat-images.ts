import { UNSENT_IMAGE_TTL_MS } from '../chat/images.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import { removeObjects } from '../media/storage.ts';
import { log } from '../security/log.ts';

const PREFIX = 'chat/';
/** Where the last run stopped; losing it only means starting from the first photo again. */
export const POSITION_KEY = 'job:unsent-images';
/** The most R2 lists and deletes at once. */
const PAGE = 1000;

type Deps = { prisma: AppPrismaClient; bucket: R2Bucket; cache: KVNamespace };

async function findUnsent(prisma: AppPrismaClient, keys: readonly string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const sent = await withSystemContext(prisma, (tx) =>
    tx.message.findMany({ where: { imageUrl: { in: [...keys] } }, select: { imageUrl: true } }),
  );
  const used = new Set(sent.map(({ imageUrl }) => imageUrl));
  return keys.filter((key) => !used.has(key));
}

/**
 * Cron: photos uploaded more than a day ago that no message uses
 * (architecture.md § 12). One page of the bucket per run, going round and
 * round, so a run costs the same however many photos there are. A photo this
 * old can no longer be sent (`assertOwnUpload`), so none is deleted under a
 * message that is just being written.
 */
export async function removeUnsentImages(
  { prisma, bucket, cache }: Deps,
  now = new Date(),
  pageSize = PAGE,
): Promise<void> {
  const from = await cache.get(POSITION_KEY);
  const page = await bucket.list({
    prefix: PREFIX,
    limit: pageSize,
    ...(from === null ? {} : { startAfter: from }),
  });
  const old = page.objects
    .filter(({ uploaded }) => now.getTime() - uploaded.getTime() > UNSENT_IMAGE_TTL_MS)
    .map(({ key }) => key);
  const unsent = await findUnsent(prisma, old);
  await removeObjects(bucket, unsent);
  if (unsent.length > 0) log('info', { event: 'unsent_images_removed', count: unsent.length });

  const last = page.objects.at(-1)?.key;
  if (page.truncated && last !== undefined) await cache.put(POSITION_KEY, last);
  else if (from !== null) await cache.delete(POSITION_KEY);
}
