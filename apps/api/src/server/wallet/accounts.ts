import { accountKey, type LedgerAccountRef } from '@solecheck/domain';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';

export type LedgerAccount = { id: string; balanceCzk: bigint };

const Row = z.object({
  id: z.uuid(),
  kind: z.string(),
  ownerId: z.uuid().nullable(),
  balanceCzk: z.bigint(),
});

/**
 * The accounts, created on first use (architecture.md § 8.1) and locked until
 * the end of the transaction, by `accountKey`. Everybody locks in the order of
 * ids and creates in the order of keys, so two postings that share accounts
 * wait for each other instead of ending in a deadlock.
 */
export async function lockAccounts(
  tx: Tx,
  refs: readonly LedgerAccountRef[],
): Promise<ReadonlyMap<string, LedgerAccount>> {
  const wanted = [...new Map(refs.map((ref) => [accountKey(ref), ref])).entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, ref]) => ref);
  await tx.ledgerAccount.createMany({
    data: wanted.map(({ kind, ownerId }) => ({ kind, ownerId })),
    skipDuplicates: true,
  });
  const rows = z.array(Row).parse(
    await tx.$queryRaw`
      select a.id, a.kind::text as kind, a.owner_id as "ownerId", a.balance_czk as "balanceCzk"
      from public.ledger_accounts a
      where ${Prisma.join(
        wanted.map(
          ({ kind, ownerId }) => Prisma.sql`
            (a.kind = ${kind}::public.ledger_account_kind and a.owner_id is not distinct from ${ownerId}::uuid)`,
        ),
        ' or ',
      )}
      order by a.id for update`,
  );
  return new Map(rows.map((row) => [accountKey(row), { id: row.id, balanceCzk: row.balanceCzk }]));
}
