import { UserRole } from '@solecheck/contracts';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.ts';
import type { AppPrismaClient } from './client.ts';

/**
 * Who a request's database work runs for (architecture.md § 10.4). RLS policies
 * read the matching transaction-local settings through `app.current_user_id()`,
 * `app.is_admin()` and `app.is_system()` (migration 0002).
 */
export type UserActor = { kind: 'user'; userId: string; role: UserRole };
export type RequestActor = UserActor | { kind: 'anonymous' };

export type Tx = Prisma.TransactionClient;

const ValidUser = z.object({ userId: z.uuid(), role: UserRole });

/** BEGIN/COMMIT plus the settings must fit well inside the Worker's request budget. */
export const REQUEST_TX_OPTIONS = { maxWait: 2_000, timeout: 5_000 } as const;

/**
 * Shorter than the transaction: its timeout cannot interrupt a query that
 * waits for a lock, so without this one the Worker would hang with it.
 */
const LOCK_TIMEOUT = '4s';

/**
 * Runs `fn` in ONE interactive transaction whose first statement sets the
 * actor with `set_config(…, true)`: transaction-local, so it is gone at COMMIT
 * or ROLLBACK and never reaches the next request on a pooled connection
 * (Hyperdrive pools in transaction mode). Every query of a request uses the
 * `tx` passed to `fn`; nothing runs outside it. An anonymous request sets
 * nothing, so RLS shows it only public rows.
 */
export async function withRequestContext<T>(
  prisma: AppPrismaClient,
  actor: RequestActor,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  // Validate before opening the transaction: a malformed id never reaches Postgres.
  const user = actor.kind === 'user' ? ValidUser.parse(actor) : null;
  return prisma.$transaction(async (tx) => {
    if (user) {
      await tx.$executeRaw`select set_config('app.user_id', ${user.userId}, true),
                                  set_config('app.role', ${user.role}, true)`;
    }
    return fn(tx);
  }, REQUEST_TX_OPTIONS);
}

/**
 * Work without a user — Queue consumers, the Stripe webhook, Cron (§ 5:
 * «Система»). `app.actor = 'system'` is transaction-local like the user
 * settings, and only server code that never runs on behalf of a request
 * calls this.
 */
export async function withSystemContext<T>(prisma: AppPrismaClient, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`select set_config('app.actor', 'system', true),
                                set_config('lock_timeout', ${LOCK_TIMEOUT}, true)`;
    return fn(tx);
  }, REQUEST_TX_OPTIONS);
}
