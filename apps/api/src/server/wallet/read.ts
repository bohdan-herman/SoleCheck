import {
  IbanLast4,
  PayoutStatus,
  WalletTransactionKind,
  type Wallet,
  type WalletPageQuery,
  type WalletTransaction,
  type WalletTransactionsPage,
} from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import { pageOf, Position, timeKey } from '../catalog/keyset.ts';
import type { Tx } from '../db/request-context.ts';
import { modelsOf, WITH_MODELS } from '../notify/compose.ts';

/**
 * The wallet as its owner sees it (U7). Every query names the owner: an
 * admin's RLS would let through everybody's money.
 */
const ACCOUNTS = {
  seller_pending: 'pending',
  seller_available: 'available',
  seller_payout_reserved: 'payout_reserved',
} as const;
type AccountKind = keyof typeof ACCOUNTS;

/** `GET /wallet`. An account that does not exist yet is an empty one. */
export async function getWallet(tx: Tx, userId: string, payoutMinCzk: number): Promise<Wallet> {
  const accounts = await tx.ledgerAccount.findMany({
    where: { ownerId: userId },
    select: { kind: true, balanceCzk: true },
  });
  const balance = (kind: AccountKind) =>
    Number(accounts.find((account) => account.kind === kind)?.balanceCzk ?? 0n);
  return {
    pendingCzk: balance('seller_pending'),
    availableCzk: balance('seller_available'),
    payoutReservedCzk: balance('seller_payout_reserved'),
    payoutMinCzk,
    hasPayoutDetails: (await tx.payoutDetails.count({ where: { userId } })) > 0,
  };
}

const Movement = Position.extend({
  kind: WalletTransactionKind,
  account: z.enum(['seller_pending', 'seller_available', 'seller_payout_reserved']),
  amountCzk: z.bigint().transform(Number),
  orderId: z.uuid().nullable(),
  payoutId: z.uuid().nullable(),
  payoutStatus: PayoutStatus.nullable(),
  ibanLast4: IbanLast4.nullable(),
  memo: z.string().nullable(),
});
type Movement = z.output<typeof Movement>;

/**
 * Money that only moves between two accounts of the same person has two
 * entries. The one of the account it has come to or left for good is enough:
 * «Peníze uvolněny +2 600 Kč», without the −2 600 Kč of what was waiting.
 */
const OTHER_SIDE = Prisma.sql`
  (t.kind = 'sale_released' and a.kind = 'seller_pending'
   or t.kind in ('payout_requested', 'payout_rejected') and a.kind = 'seller_payout_reserved')`;

export function buildMovements(userId: string, at: Position | null, limit: number): Prisma.Sql {
  const after = at
    ? Prisma.sql`and (e.created_at, e.id) < (${at.key}::timestamptz, ${at.id}::uuid)`
    : Prisma.empty;
  return Prisma.sql`
    select e.id, ${timeKey(Prisma.sql`e.created_at`)} as key, a.kind::text as account,
      e.amount_czk as "amountCzk", t.kind::text as kind, t.order_id as "orderId",
      t.payout_request_id as "payoutId", t.memo,
      p.status::text as "payoutStatus", p.iban_last4 as "ibanLast4"
    from public.ledger_accounts a
    join public.ledger_entries e on e.account_id = a.id
    join public.ledger_transactions t on t.id = e.transaction_id
    left join public.payout_requests p on p.id = t.payout_request_id
    where a.owner_id = ${userId}::uuid and not ${OTHER_SIDE} ${after}
    order by e.created_at desc, e.id desc limit ${limit + 1}`;
}

/** What the movements are about, by the id of the order: «Nike Dunk Low». */
async function modelsByOrder(tx: Tx, rows: readonly Movement[]): Promise<ReadonlyMap<string, string>> {
  const ids = rows.flatMap(({ orderId }) => orderId ?? []);
  const orders = await tx.order.findMany({ where: { id: { in: ids } }, include: WITH_MODELS });
  return new Map(orders.map(({ id, items }) => [id, modelsOf(items)]));
}

function titleOf({ orderId, ibanLast4 }: Movement, models: ReadonlyMap<string, string>): string {
  if (ibanLast4 !== null) return `Výplata na účet …${ibanLast4}`;
  const sold = orderId === null ? undefined : models.get(orderId);
  return sold === undefined ? 'Úprava zůstatku' : `Prodej · ${sold}`;
}

/** `GET /wallet/transactions`, the newest first. */
export async function listMovements(
  tx: Tx,
  userId: string,
  query: WalletPageQuery,
): Promise<WalletTransactionsPage> {
  const { rows, nextCursor } = await pageOf({ ...query, list: 'movements' }, async (at) =>
    Movement.array().parse(await tx.$queryRaw(buildMovements(userId, at, query.limit))),
  );
  const models = await modelsByOrder(tx, rows);
  return {
    items: rows.map((row): WalletTransaction => {
      const { id, key, kind, account, amountCzk, orderId, payoutId, payoutStatus, memo } = row;
      return {
        id,
        kind,
        title: titleOf(row, models),
        payoutStatus,
        account: ACCOUNTS[account],
        amountCzk,
        orderId,
        payoutId,
        memo,
        createdAt: new Date(key).toISOString(),
      };
    }),
    nextCursor,
  };
}
