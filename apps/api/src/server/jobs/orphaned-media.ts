import { z } from 'zod';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import { parseMediaKey } from '../media/keys.ts';
import { ORPHAN_AFTER_MS } from '../media/storage.ts';
import { log } from '../security/log.ts';
import { nightOf } from './reconcile-ledger.ts';

/** The most R2 lists, and deletes, at once. */
const PAGE = 1000;
/** A page is one listing, two queries and one deletion: far from what one run of a Worker may ask for. */
const MAX_PAGES_PER_RUN = 5;
const MAX_RUN_MS = 30_000;
/**
 * Many times more than what is really left behind in a day. If there is ever
 * more, something else is wrong, such as a bucket next to the database of
 * another environment, and somebody should look before the rest is gone.
 */
const MAX_REMOVED_PER_NIGHT = 1000;

/** Where the last run stopped. Losing it only means starting from the first object again. */
export const STATE_KEY = 'job:orphaned-media';
const State = z.object({
  night: z.string(),
  /** This night there is nothing more to do. */
  isDone: z.boolean(),
  /** The last object looked at; null means from the beginning. */
  after: z.string().nullable(),
  removed: z.number().int(),
});
type State = z.infer<typeof State>;

export type OrphanLimits = { page: number; pagesPerRun: number; removedPerNight: number };
const LIMITS: OrphanLimits = {
  page: PAGE,
  pagesPerRun: MAX_PAGES_PER_RUN,
  removedPerNight: MAX_REMOVED_PER_NIGHT,
};

type Deps = { prisma: AppPrismaClient; bucket: R2Bucket; cache: KVNamespace };

/** Throws when KV does not answer: without the count of this night nothing may be deleted. */
async function readState(cache: KVNamespace, night: string): Promise<State> {
  const fresh = { night, isDone: false, after: null, removed: 0 };
  const stored = State.safeParse(await cache.get(STATE_KEY, 'json'));
  if (!stored.success) return fresh;
  // A night that has not got to the end is finished by the next one.
  return stored.data.night === night ? stored.data : { ...fresh, after: stored.data.after };
}

const Keys = z.array(z.object({ key: z.string() }));

/**
 * Those of the keys the database knows nothing about, in any of the columns
 * that hold one. A key is here only if the query has said so: without the
 * rights of the system RLS would hide the rows and everything would look
 * abandoned, so then it returns nothing at all.
 */
export async function findOrphans(prisma: AppPrismaClient, keys: readonly string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const asked = [...keys];
  const rows = await withSystemContext(
    prisma,
    (tx) => tx.$queryRaw`
      select key from unnest(${asked}::text[]) as asked (key) where app.is_system()
      except (
        select url from public.listing_photos where url = any(${asked}::text[])
        union all
        select thumb_url from public.listing_photos where thumb_url = any(${asked}::text[])
        union all
        select image_url from public.products where image_url = any(${asked}::text[])
        union all
        select image_url from public.messages where image_url = any(${asked}::text[]))`,
  );
  return Keys.parse(rows).map(({ key }) => key);
}

/** Old enough to have its row, if it was ever to have one, and of a kind we store. */
function isCandidate({ key, uploaded }: R2Object, now: Date): boolean {
  return parseMediaKey(key) !== null && now.getTime() - uploaded.getTime() > ORPHAN_AFTER_MS;
}

/** Deletes what is still abandoned at the last moment. Throws, and deletes nothing, when the database does not answer. */
async function removeOrphans({ prisma, bucket }: Deps, objects: R2Object[], now: Date, max: number) {
  const candidates = objects.filter((object) => isCandidate(object, now)).map(({ key }) => key);
  const found = await findOrphans(prisma, candidates);
  const orphans = await findOrphans(prisma, found.slice(0, max));
  if (orphans.length > 0) await bucket.delete(orphans);
  return { removed: orphans.length, isCut: found.length > max };
}

/** One page of the bucket; the state after it. */
async function sweepPage(deps: Deps, state: State, now: Date, limits: OrphanLimits): Promise<State> {
  const page = await deps.bucket.list({
    limit: limits.page,
    ...(state.after === null ? {} : { startAfter: state.after }),
  });
  const max = limits.removedPerNight - state.removed;
  const { removed, isCut } = await removeOrphans(deps, page.objects, now, max);
  const total = state.removed + removed;
  if (removed > 0) log('info', { event: 'orphaned_media_removed', count: removed });
  const unknown = page.objects.filter(({ key }) => parseMediaKey(key) === null).length;
  if (unknown > 0) log('warn', { event: 'unknown_media_kept', count: unknown });
  if (isCut) {
    log('error', { event: 'orphaned_media_limit', count: total });
    // The same page again the next night.
    return { ...state, isDone: true, removed: total };
  }
  const last = page.objects.at(-1)?.key;
  const isLast = !page.truncated || last === undefined;
  return { ...state, isDone: isLast, after: isLast ? null : last, removed: total };
}

/**
 * Cron: photos no row points to, a day after they were uploaded (architecture.md
 * § 12): of a message never sent, of an upload cut off, of a draft whose photos
 * could not be deleted with it. The whole bucket once a night, page by page
 * over as many runs as it takes. What is deleted here cannot be brought back,
 * so in any doubt an object stays. Two runs at once only do the same twice.
 */
export async function removeOrphanedMedia(
  deps: Deps,
  now = new Date(),
  limits: OrphanLimits = LIMITS,
): Promise<void> {
  const before = await readState(deps.cache, nightOf(now));
  if (before.isDone) return;
  const started = Date.now();
  let state = before;
  try {
    for (let pages = 0; pages < limits.pagesPerRun && !state.isDone; pages += 1) {
      if (Date.now() - started > MAX_RUN_MS) break;
      state = await sweepPage(deps, state, now, limits);
    }
  } finally {
    // Also after a failure: the pages before it are done, and the failed one comes again.
    if (state !== before) await deps.cache.put(STATE_KEY, JSON.stringify(state));
  }
}
