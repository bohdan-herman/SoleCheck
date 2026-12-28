import { log } from '../security/log.ts';

/**
 * How long an object may be without a row that points to it; then Cron deletes
 * it (server/jobs/orphaned-media.ts). Whatever gives an old object its row must
 * stop doing so earlier, as `SENDABLE_MS` does.
 */
export const ORPHAN_AFTER_MS = 24 * 60 * 60_000;

/**
 * Removes objects nothing in the database points to any more. Never throws:
 * the change they belonged to is already committed, and a leftover object is
 * invisible (every read of a photo starts at its row or at its listing).
 */
export async function removeObjects(bucket: R2Bucket, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    await bucket.delete([...keys]);
  } catch {
    log('error', { event: 'media_delete_failed', count: keys.length });
  }
}

/** Every object of a deleted listing, also what an interrupted upload has left behind. */
export async function removeListingObjects(bucket: R2Bucket, listingId: string): Promise<void> {
  try {
    const prefix = `listings/${listingId}/`;
    let page = await bucket.list({ prefix });
    await removeObjects(
      bucket,
      page.objects.map((object) => object.key),
    );
    while (page.truncated) {
      page = await bucket.list({ prefix, cursor: page.cursor });
      await removeObjects(
        bucket,
        page.objects.map((object) => object.key),
      );
    }
  } catch {
    log('error', { event: 'media_delete_failed', reason: 'listing' });
  }
}
