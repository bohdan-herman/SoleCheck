import { createScheduledController } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import worker from '../index.ts';
import { EXPIRING_TABLES } from '../server/jobs/expired-rows.ts';
import { nightlyKey } from '../server/jobs/nightly.ts';
import { STATE_KEY } from '../server/jobs/orphaned-media.ts';
import { nightOf } from '../server/jobs/reconcile-ledger.ts';

/**
 * The jobs that delete have «done this night»: the database is shared with the
 * developer and with every other test, and what is old in it is not ours.
 */
async function skipNightlyCleanup(): Promise<void> {
  const night = nightOf(new Date());
  await Promise.all(EXPIRING_TABLES.map((name) => env.CACHE.put(nightlyKey(name), night)));
  await env.CACHE.put(STATE_KEY, JSON.stringify({ night, isDone: true, after: null, removed: 0 }));
}

/** One run of the Cron, without its nightly cleanup. */
export async function runCron(bindings: Partial<Env> = {}): Promise<void> {
  await skipNightlyCleanup();
  await worker.scheduled(createScheduledController({ cron: '*/5 * * * *' }), { ...env, ...bindings });
}
