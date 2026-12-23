import { accountKey, assertBalanced, mustStayPositive, type LedgerLine } from '@solecheck/domain';
import type { LedgerTxKind } from '../../generated/prisma/enums.ts';
import type { Tx } from '../db/request-context.ts';
import { lockAccounts, type LedgerAccount } from './accounts.ts';

export type Posting = {
  kind: LedgerTxKind;
  /** One per event, e.g. `sale_paid:{order_id}`: the same event is never written twice (§ 8.3). */
  idempotencyKey: string;
  orderId?: string;
  payoutRequestId?: string;
  /** The person behind it; missing for the system. */
  createdBy?: string;
  memo?: string;
  lines: readonly LedgerLine[];
};

/** A seller does not have the money the posting would take. */
export class InsufficientBalanceError extends Error {
  override readonly name = 'InsufficientBalanceError';
}

/** The new transaction's id, or null when the event has been posted already; one being posted right now is waited for. */
async function claim(tx: Tx, { lines: _lines, ...posting }: Posting): Promise<string | null> {
  const [created] = await tx.ledgerTransaction.createManyAndReturn({
    data: [posting],
    skipDuplicates: true,
    select: { id: true },
  });
  return created?.id ?? null;
}

async function writeLines(
  tx: Tx,
  transactionId: string,
  lines: readonly LedgerLine[],
  accounts: Map<string, LedgerAccount>,
): Promise<void> {
  const entries = lines.map(({ account, amountCzk }) => {
    const row = accounts.get(accountKey(account));
    if (!row) throw new Error('a ledger account is missing after it was created');
    const amount = BigInt(amountCzk);
    if (mustStayPositive(account) && row.balanceCzk + amount < 0n) {
      throw new InsufficientBalanceError('the posting would take more than the seller has');
    }
    accounts.set(accountKey(account), { id: row.id, balanceCzk: row.balanceCzk + amount });
    return { accountId: row.id, amountCzk: amount };
  });
  await tx.ledgerEntry.createMany({ data: entries.map((entry) => ({ transactionId, ...entry })) });
  for (const { accountId, amountCzk } of entries) {
    await tx.ledgerAccount.update({
      where: { id: accountId },
      data: { balanceCzk: { increment: amountCzk }, version: { increment: 1 } },
      select: { id: true },
    });
  }
}

/**
 * Writes money events to the ledger, in the caller's transaction, which must
 * run as the system: nobody else may (RLS, 0002). Events already written are
 * left out. Several events of one transaction go in one call, so that all
 * their accounts are locked at once and in one order. Returns the keys written.
 */
export async function postAll(tx: Tx, postings: readonly Posting[]): Promise<string[]> {
  for (const { lines } of postings) assertBalanced(lines);
  const claimed: { id: string; posting: Posting }[] = [];
  for (const posting of [...postings].sort((a, b) => (a.idempotencyKey < b.idempotencyKey ? -1 : 1))) {
    const id = await claim(tx, posting);
    if (id !== null) claimed.push({ id, posting });
  }
  if (claimed.length === 0) return [];
  const accounts = new Map(
    await lockAccounts(
      tx,
      claimed.flatMap(({ posting }) => posting.lines.map(({ account }) => account)),
    ),
  );
  for (const { id, posting } of claimed) await writeLines(tx, id, posting.lines, accounts);
  return claimed.map(({ posting }) => posting.idempotencyKey);
}

/** One event; false when it has been posted already. */
export async function post(tx: Tx, posting: Posting): Promise<boolean> {
  return (await postAll(tx, [posting])).length === 1;
}
