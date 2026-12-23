import { isPublicListing } from '@solecheck/domain';
import { chatImageVisibility } from '../chat/image-visibility.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withRequestContext, type RequestActor } from '../db/request-context.ts';
import { log } from '../security/log.ts';
import type { MediaKey } from './keys.ts';

/** Who may see an object: everyone (cached for good), only this caller, or nobody. */
export type MediaVisibility = 'public' | 'private' | 'none';

/** architecture.md § 12. */
export const VISIBILITY_TTL_SECONDS = 300;
const PUBLIC = 'public';

export function visibilityCacheKey(listingId: string): string {
  return `lv:${listingId}`;
}

type Deps = {
  prisma: AppPrismaClient;
  cache: KVNamespace;
  bucket: R2Bucket;
  /** Keeps work going after the response, while `prisma` still works. */
  defer: (work: Promise<unknown>) => void;
};

/**
 * After the commit of any transition out of the public statuses (withdraw,
 * reopen, …): without it, photos stay open to everyone for up to the TTL.
 */
export async function forgetVisibility(cache: KVNamespace, listingId: string): Promise<void> {
  try {
    await cache.delete(visibilityCacheKey(listingId));
  } catch {
    log('error', { event: 'cache_delete_failed', reason: 'lv' });
  }
}

async function isCachedPublic(cache: KVNamespace, listingId: string): Promise<boolean> {
  try {
    return (await cache.get(visibilityCacheKey(listingId))) === PUBLIC;
  } catch {
    log('warn', { event: 'cache_read_failed', reason: 'lv' });
    return false;
  }
}

function readListing(prisma: AppPrismaClient, actor: RequestActor, listingId: string) {
  return withRequestContext(prisma, actor, (tx) =>
    tx.listing.findUnique({ where: { id: listingId }, select: { status: true, sellerId: true } }),
  );
}

/**
 * The listing may be withdrawn between our read and this write, and then
 * `forgetVisibility` has already run. So the status is read once more after
 * the write: either we see the change here, or the seller's delete comes last.
 */
async function rememberPublic({ prisma, cache }: Deps, actor: RequestActor, listingId: string) {
  try {
    await cache.put(visibilityCacheKey(listingId), PUBLIC, { expirationTtl: VISIBILITY_TTL_SECONDS });
  } catch {
    log('warn', { event: 'cache_write_failed', reason: 'lv' });
    return;
  }
  const listing = await readListing(prisma, actor, listingId).catch(() => null);
  if (!listing || !isPublicListing(listing.status)) await forgetVisibility(cache, listingId);
}

/**
 * Only «public» is cached. Everything else asks the database again, so a
 * listing shows its photos the moment it is published, and made-up ids cannot
 * fill the cache.
 */
async function listingVisibility(
  deps: Deps,
  actor: RequestActor,
  listingId: string,
): Promise<MediaVisibility> {
  if (await isCachedPublic(deps.cache, listingId)) return 'public';
  const listing = await readListing(deps.prisma, actor, listingId);
  if (!listing) return 'none';
  if (isPublicListing(listing.status)) {
    deps.defer(rememberPublic(deps, actor, listingId));
    return 'public';
  }
  // RLS already hides the row from others; the service decides by itself anyway (§ 10.4).
  const mayView = actor.kind === 'user' && (actor.role === 'admin' || actor.userId === listing.sellerId);
  return mayView ? 'private' : 'none';
}

export async function mediaVisibility(
  deps: Deps,
  actor: RequestActor,
  key: MediaKey,
): Promise<MediaVisibility> {
  switch (key.kind) {
    case 'products':
      return 'public';
    case 'listings':
      return listingVisibility(deps, actor, key.ownerId);
    case 'chat':
      return chatImageVisibility(deps, actor, key);
  }
}
