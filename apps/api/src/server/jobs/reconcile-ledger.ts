import { z } from 'zod';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { log } from '../security/log.ts';

/** 2:00 UTC is 3 or 4 in the morning in Prague. */
const NIGHT_STARTS_AFTER_MS = 2 * 60 * 60_000;

/** The night whose check is due: until 2:00 UTC it is still the previous one. */
export const nightOf = (now: Date): string =>
  new Date(now.getTime() - NIGHT_STARTS_AFTER_MS).toISOString().slice(0, 10);

const Books = z.tuple([z.object({ accounts: z.number().int(), total: z.bigint() })]);

/**
 * The invariants of § 8.1: every cached balance is the sum of its entries, and
 * all balances together are 0. One statement sees one snapshot, so a sale that
 * is being posted meanwhile is there with all of its parts or not at all; and a
 * plain SELECT takes no lock that a posting would wait for.
 */
export async function checkBooks(tx: Tx): Promise<{ accounts: number; total: bigint }> {
  const [books] = Books.parse(
    await tx.$queryRaw`
      select count(*) filter (where a.balance_czk <> coalesce(e.sum, 0))::int as accounts,
             coalesce(sum(a.balance_czk), 0)::bigint as total
      from public.ledger_accounts a
      left join (select account_id, sum(amount_czk) as sum from public.ledger_entries group by account_id) e
        on e.account_id = a.id`,
  );
  return books;
}

/**
 * Cron: once a night, by the first run after 2:00 UTC. When that one is lost,
 * by any later one: what counts is whether the night has its row. Nothing is
 * repaired here; a person has to find out what has happened.
 */
export async function reconcileLedger(prisma: AppPrismaClient, now = new Date()): Promise<void> {
  const night = nightOf(now);
  const found = await withSystemContext(prisma, async (tx) => {
    const key = { night: new Date(night) };
    if (await tx.ledgerCheck.findUnique({ where: key, select: { night: true } })) return null;
    const { accounts, total } = await checkBooks(tx);
    const mismatches = accounts + (total === 0n ? 0 : 1);
    // Another run may have been faster: only the one whose row it is speaks about it.
    const { count } = await tx.ledgerCheck.createMany({
      data: { ...key, mismatches },
      skipDuplicates: true,
    });
    return count === 1 ? mismatches : null;
  });
  if (found === null) return;
  if (found === 0) log('info', { event: 'ledger_reconciled' });
  else log('error', { event: 'ledger_mismatch', count: found });
}
