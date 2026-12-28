import { nightOf } from './reconcile-ledger.ts';

/** Which night a job has finished; more than a night, so that a day without Cron changes nothing. */
const REMEMBERED_SECONDS = 3 * 24 * 60 * 60;

export const nightlyKey = (name: string) => `job:nightly:${name}`;

/**
 * For Cron, which runs every 5 minutes: does `work` once a night, in as many
 * runs as it needs. `work` says whether it has got to the end. The mark is only
 * in KV: two runs at once, or a mark that is lost, make the job run twice, so
 * whatever runs here must not mind that.
 */
export async function onceANight(
  cache: KVNamespace,
  name: string,
  work: () => Promise<boolean>,
  now = new Date(),
): Promise<void> {
  const night = nightOf(now);
  if ((await cache.get(nightlyKey(name))) === night) return;
  if (await work()) await cache.put(nightlyKey(name), night, { expirationTtl: REMEMBERED_SECONDS });
}
