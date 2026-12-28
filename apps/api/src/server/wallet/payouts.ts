import type {
  Payout,
  PayoutsPage,
  PayoutStatus,
  RequestPayoutInput,
  WalletPageQuery,
} from '@solecheck/contracts';
import { accountKey, ibanLast4, payoutRequestedLines } from '@solecheck/domain';
import { z } from 'zod';
import { Prisma, type PayoutRequest } from '../../generated/prisma/client.ts';
import { pageOf, Position, timeKey } from '../catalog/keyset.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { idempotently } from '../security/idempotency.ts';
import { lockAccounts } from './accounts.ts';
import { SealedIbanError, type IbanVault } from './crypto.ts';
import { readBankAccount, saveDetails, sealDetails, type BankAccount } from './payout-details.ts';
import { post } from './post.ts';

/** A row without what is encrypted in it: nobody who only shows a payout needs that. */
export type PayoutRow = Omit<PayoutRequest, 'ibanSnapshotEncrypted'>;
export const WITHOUT_IBAN = { ibanSnapshotEncrypted: true } as const satisfies Prisma.PayoutRequestOmit;

export function toPayout(row: PayoutRow): Payout {
  const { id, amountCzk, status, ibanLast4, bankReference, rejectReason, createdAt, decidedAt, paidAt } = row;
  return {
    id,
    amountCzk,
    status,
    ibanLast4,
    bankReference,
    rejectReason,
    createdAt: createdAt.toISOString(),
    decidedAt: decidedAt?.toISOString() ?? null,
    paidAt: paidAt?.toISOString() ?? null,
  };
}

/** The payouts of these ids in this order. */
export async function readPayouts(tx: Tx, ids: readonly string[]): Promise<PayoutRow[]> {
  const rows = await tx.payoutRequest.findMany({ where: { id: { in: [...ids] } }, omit: WITHOUT_IBAN });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export function buildOwnPayoutKeys(userId: string, at: Position | null, limit: number): Prisma.Sql {
  const after = at
    ? Prisma.sql`and (created_at, id) < (${at.key}::timestamptz, ${at.id}::uuid)`
    : Prisma.empty;
  return Prisma.sql`
    select id, ${timeKey(Prisma.sql`created_at`)} as key from public.payout_requests
    where user_id = ${userId}::uuid ${after}
    order by created_at desc, id desc limit ${limit + 1}`;
}

/** `GET /wallet/payouts`: only the caller's, whatever their role. */
export async function listOwnPayouts(tx: Tx, userId: string, query: WalletPageQuery): Promise<PayoutsPage> {
  const { rows, nextCursor } = await pageOf({ ...query, list: 'payouts' }, async (at) =>
    Position.array().parse(await tx.$queryRaw(buildOwnPayoutKeys(userId, at, query.limit))),
  );
  const payouts = await readPayouts(
    tx,
    rows.map(({ id }) => id),
  );
  return { items: payouts.map(toPayout), nextCursor };
}

/** What has happened to a payout, for its owner. */
export type PayoutChange = { payoutId: string; status: PayoutStatus };

export type PayoutDeps = {
  prisma: AppPrismaClient;
  payoutMinCzk: number;
  /** Throws without a usable key. */
  vault: () => IbanVault;
  /** Called once for every change, after its commit, by whoever has made it. */
  onChange: (change: PayoutChange) => void;
};

type Wanted = {
  userId: string;
  key: string;
  amountCzk: number;
  /** From the request; null means the saved one. */
  account: BankAccount | null;
};

/**
 * The accounts of the wallet, locked: of two requests, and of a request and a
 * sale, the second one sees what the first has left.
 */
async function assertAffordable(tx: Tx, wanted: Wanted, minCzk: number): Promise<void> {
  const { userId, amountCzk } = wanted;
  const accounts = await lockAccounts(
    tx,
    payoutRequestedLines(userId, amountCzk).map(({ account }) => account),
  );
  // First of all: with a request open the balance is lower because of it, and that is what to say.
  const open = await tx.payoutRequest.count({
    where: { userId, status: { in: ['requested', 'approved'] } },
  });
  if (open > 0) throw new ApiError(409, 'payout_open');
  if (amountCzk < minCzk) throw new ApiError(422, 'below_minimum');
  const available = accounts.get(accountKey({ kind: 'seller_available', ownerId: userId }));
  if (!available || available.balanceCzk < BigInt(amountCzk)) throw new ApiError(422, 'insufficient_funds');
}

async function savedAccount(tx: Tx, vault: IbanVault, userId: string): Promise<BankAccount> {
  const details = await tx.payoutDetails.findUnique({ where: { userId } });
  if (!details) throw new ApiError(422, 'payout_details_missing');
  const iban = await vault.open(details.ibanEncrypted, { userId });
  if (ibanLast4(iban) !== details.ibanLast4)
    throw new SealedIbanError('is not the number shown to its owner');
  return { iban, accountHolder: details.accountHolder };
}

/** The request with its own copy of the account, and its money set aside. Returns the id. */
async function createPayout(tx: Tx, vault: IbanVault, wanted: Wanted): Promise<string> {
  const { userId, key, amountCzk, account } = wanted;
  const { iban, accountHolder } = account ?? (await savedAccount(tx, vault, userId));
  // Known before the row is, because the number is sealed for it.
  const id = crypto.randomUUID();
  await tx.payoutRequest.create({
    data: {
      id,
      userId,
      amountCzk,
      status: 'requested',
      ibanSnapshotEncrypted: await vault.seal(iban, { userId, payoutId: id }),
      ibanLast4: ibanLast4(iban),
      accountHolder,
      idempotencyKey: key,
    },
    select: { id: true },
  });
  const isWritten = await post(tx, {
    kind: 'payout_requested',
    idempotencyKey: `payout_requested:${id}`,
    payoutRequestId: id,
    createdBy: userId,
    lines: payoutRequestedLines(userId, amountCzk),
  });
  if (!isWritten) throw new Error('the money of a payout was set aside before it was asked for');
  return id;
}

/** Only the id: the answer is read again every time. */
export const PayoutRef = z.object({ payoutId: z.uuid() });

/**
 * `POST /wallet/payouts` (architecture.md § 8.4), once per idempotency key; a
 * repeated request gets the same payout as it is now.
 */
export async function requestPayout(
  { prisma, payoutMinCzk, vault: openVault, onChange }: PayoutDeps,
  { userId, key }: { userId: string; key: string },
  { amountCzk, bankAccount, saveBankAccount }: z.output<typeof RequestPayoutInput>,
): Promise<Payout> {
  const vault = openVault();
  const account = bankAccount ? readBankAccount(bankAccount) : null;
  const toSave = account && saveBankAccount ? await sealDetails(vault, userId, account) : null;
  // Of the account only a keyed fingerprint: the hash of the request stays in the database.
  const mark = account && (await vault.fingerprint(JSON.stringify([account.iban, account.accountHolder])));
  const input = { amountCzk, account: mark, isSaved: toSave !== null };

  const { row, isNew } = await withSystemContext(prisma, async (tx) => {
    let isNew = false;
    const { payoutId } = await idempotently(
      tx,
      { userId, key, route: 'POST /wallet/payouts', input },
      PayoutRef,
      async () => {
        // The key itself is forgotten after a day (§ 5.16), the payout made with it is not.
        const made = await tx.payoutRequest.findUnique({
          where: { userId_idempotencyKey: { userId, idempotencyKey: key } },
          select: { id: true },
        });
        if (made) return { payoutId: made.id };
        const wanted = { userId, key, amountCzk, account };
        await assertAffordable(tx, wanted, payoutMinCzk);
        if (toSave) await saveDetails(tx, userId, toSave);
        isNew = true;
        return { payoutId: await createPayout(tx, vault, wanted) };
      },
    );
    const row = await tx.payoutRequest.findUniqueOrThrow({ where: { id: payoutId }, omit: WITHOUT_IBAN });
    return { row, isNew };
  });
  if (isNew) onChange({ payoutId: row.id, status: row.status });
  return toPayout(row);
}
