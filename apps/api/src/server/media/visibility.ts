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
  waitUntil: (promise: Promise<unknown>) => void;
};

async function isCachedPublic(cache: KVNamespace, listingId: string): Promise<boolean> {
  try {
    return (await cache.get(visibilityCacheKey(listingId))) === PUBLIC;
  } catch {
    log('warn', { event: 'cache_read_failed', reason: 'lv' });
    return false;
  }
}

/**
 * Only «public» is cached. Everything else asks the database again, so a
 * listing shows its photos the moment it is published, and made-up ids cannot
 * fill the cache.
 */
async function listingVisibility(
  { prisma, cache, waitUntil }: Deps,
  actor: RequestActor,
  listingId: string,
): Promise<MediaVisibility> {
  if (await isCachedPublic(cache, listingId)) return 'public';
  const listing = await withRequestContext(prisma, actor, (tx) =>
    tx.listing.findUnique({ where: { id: listingId }, select: { status: true, sellerId: true } }),
  );
  if (!listing) return 'none';
  if (listing.status === 'active' || listing.status === 'sold') {
    waitUntil(
      cache
        .put(visibilityCacheKey(listingId), PUBLIC, { expirationTtl: VISIBILITY_TTL_SECONDS })
        .catch(() => {
          log('warn', { event: 'cache_write_failed', reason: 'lv' });
        }),
    );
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
      // TODO(M4): participants of the conversation, or an admin with a report. Until then nobody.
      return 'none';
  }
}
