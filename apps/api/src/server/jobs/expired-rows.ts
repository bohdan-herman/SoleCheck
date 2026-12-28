import { Prisma } from '../../generated/prisma/client.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { log } from '../security/log.ts';
import { onceANight } from './nightly.ts';

/** Few enough for one short transaction: nobody waits for its locks for long. */
const BATCH = 1000;
/** The rest waits for the next run, five minutes later. */
const MAX_BATCHES = 20;

type Expired = { table: Prisma.Sql; time: Prisma.Sql; keptFor: Prisma.Sql };

/**
 * What nobody needs any more, and since when. Nothing here is a record of what
 * people have done: how long that is kept is up to the customer.
 */
const EXPIRED = {
  /** § 5.16. What protects each operation after that is in the same place. */
  idempotency_keys: {
    table: Prisma.sql`public.idempotency_keys`,
    time: Prisma.sql`created_at`,
    keptFor: Prisma.sql`interval '24 hours'`,
  },
  /** § 5.10. Stripe repeats an event for days, not for months. */
  stripe_events: {
    table: Prisma.sql`public.stripe_events`,
    time: Prisma.sql`received_at`,
    keptFor: Prisma.sql`interval '90 days'`,
  },
  /** A day longer than they are good for: an old code is still told apart from a wrong one (`code_expired`). */
  auth_verifications: {
    table: Prisma.sql`public.auth_verifications`,
    time: Prisma.sql`expires_at`,
    keptFor: Prisma.sql`interval '24 hours'`,
  },
  /** Also those Google has opened and no app has picked up (server/auth/google-bridge.ts). */
  auth_sessions: {
    table: Prisma.sql`public.auth_sessions`,
    time: Prisma.sql`expires_at`,
    keptFor: Prisma.sql`interval '0'`,
  },
} as const satisfies Record<string, Expired>;

export type ExpiringTable = keyof typeof EXPIRED;
export const EXPIRING_TABLES = Object.keys(EXPIRED) as ExpiringTable[];

/** The oldest ones; a row somebody is just working with is left for the next time. */
export async function deleteExpired(tx: Tx, name: ExpiringTable, limit: number): Promise<number> {
  const { table, time, keptFor } = EXPIRED[name];
  return tx.$executeRaw`
    delete from ${table} where ctid = any(array(
      select ctid from ${table} where ${time} < now() - ${keptFor}
      order by ${time} limit ${limit} for update skip locked))`;
}

/** Until a batch is not full, or until it is enough for one run. */
export async function inBatches(
  removeBatch: (limit: number) => Promise<number>,
  { batch = BATCH, maxBatches = MAX_BATCHES } = {},
): Promise<{ removed: number; isDone: boolean }> {
  let removed = 0;
  for (let count = 0; count < maxBatches; count += 1) {
    const inThisOne = await removeBatch(batch);
    removed += inThisOne;
    if (inThisOne < batch) return { removed, isDone: true };
  }
  return { removed, isDone: false };
}

/** Cron: one table; each has a job of its own, so that one that fails does not stop the others. */
export async function removeExpiredRows(
  { prisma, cache }: { prisma: AppPrismaClient; cache: KVNamespace },
  name: ExpiringTable,
): Promise<void> {
  await onceANight(cache, name, async () => {
    const { removed, isDone } = await inBatches((limit) =>
      withSystemContext(prisma, (tx) => deleteExpired(tx, name, limit)),
    );
    if (removed > 0) log('info', { event: 'expired_rows_removed', reason: name, count: removed });
    return isDone;
  });
}
