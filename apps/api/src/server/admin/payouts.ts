import type {
  AdminPayout,
  AdminPayoutsPage,
  AdminPayoutsQuery,
  DecidePayoutInput,
  PayoutBankDetails,
  PayoutStatus,
} from '@solecheck/contracts';
import { canTransitionPayout, isOpenPayout, payoutPaidLines, payoutRejectedLines } from '@solecheck/domain';
import type { z } from 'zod';
import { Prisma, type PayoutRequest } from '../../generated/prisma/client.ts';
import { pageOf, Position, timeKey } from '../catalog/keyset.ts';
import { getPublicProfiles } from '../catalog/public-profile.ts';
import { whereAll } from '../catalog/sql.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { idempotently } from '../security/idempotency.ts';
import type { IbanVault } from '../wallet/crypto.ts';
import { PayoutRef, readPayouts, toPayout, type PayoutDeps, type PayoutRow } from '../wallet/payouts.ts';
import { post } from '../wallet/post.ts';
import { writeAudit } from './audit.ts';

/** Payouts for administrators (AD9, AD9a). Routes let only admins in. */

/** Written out, not sent as parameters: only so does the planner use the partial indexes (0015). */
const LITERALS: Readonly<Record<PayoutStatus, Prisma.Sql>> = {
  requested: Prisma.sql`'requested'`,
  approved: Prisma.sql`'approved'`,
  paid: Prisma.sql`'paid'`,
  rejected: Prisma.sql`'rejected'`,
};

/** What waits for an admin goes from the longest waiting; anything else from the newest. */
export function buildPayoutKeys({ status, limit }: AdminPayoutsQuery, at: Position | null): Prisma.Sql {
  const isQueue = status !== undefined && status.length > 0 && status.every(isOpenPayout);
  const direction = isQueue ? Prisma.sql`asc` : Prisma.sql`desc`;
  const beyond = isQueue ? Prisma.sql`>` : Prisma.sql`<`;
  const conditions: Prisma.Sql[] = [];
  if (status?.length) {
    conditions.push(Prisma.sql`status in (${Prisma.join(status.map((one) => LITERALS[one]))})`);
  }
  if (at) conditions.push(Prisma.sql`(created_at, id) ${beyond} (${at.key}::timestamptz, ${at.id}::uuid)`);
  return Prisma.sql`
    select id, ${timeKey(Prisma.sql`created_at`)} as key
    from public.payout_requests ${whereAll(conditions)}
    order by created_at ${direction}, id ${direction} limit ${limit + 1}`;
}

/** Who asks, and what they have left. Still without the account number: that is `revealBankDetails`. */
async function toItems(tx: Tx, rows: readonly PayoutRow[]): Promise<AdminPayout[]> {
  const userIds = [...new Set(rows.map(({ userId }) => userId))];
  const profiles = await getPublicProfiles(tx, userIds);
  const accounts = await tx.ledgerAccount.findMany({
    where: { ownerId: { in: userIds }, kind: 'seller_available' },
    select: { ownerId: true, balanceCzk: true },
  });
  const balances = new Map(accounts.map(({ ownerId, balanceCzk }) => [ownerId, Number(balanceCzk)]));
  return rows.map((row) => {
    const user = profiles.get(row.userId);
    if (!user) throw new Error('a payout belongs to nobody');
    return {
      ...toPayout(row),
      user,
      accountHolder: row.accountHolder,
      walletAvailableCzk: balances.get(row.userId) ?? 0,
    };
  });
}

/** `GET /admin/payouts`. */
export async function listPayouts(tx: Tx, query: AdminPayoutsQuery): Promise<AdminPayoutsPage> {
  const { rows, nextCursor } = await pageOf(query, async (at) =>
    Position.array().parse(await tx.$queryRaw(buildPayoutKeys(query, at))),
  );
  const payouts = await readPayouts(
    tx,
    rows.map(({ id }) => id),
  );
  return { items: await toItems(tx, payouts), nextCursor };
}

/** `GET /admin/payouts/{id}`. */
export async function getPayout(tx: Tx, payoutId: string): Promise<AdminPayout> {
  const [item] = await toItems(tx, await readPayouts(tx, [payoutId]));
  if (!item) throw new ApiError(404, 'not_found');
  return item;
}

/**
 * `GET /admin/payouts/{id}/bank-details`: the only way an account number ever
 * leaves the server. Who has seen it is written in the same transaction, so
 * without the record there is no answer either.
 */
export async function revealBankDetails(
  tx: Tx,
  vault: IbanVault,
  { adminId, payoutId }: { adminId: string; payoutId: string },
): Promise<PayoutBankDetails> {
  const payout = await tx.payoutRequest.findUnique({ where: { id: payoutId } });
  if (!payout) throw new ApiError(404, 'not_found');
  await writeAudit(tx, {
    actorId: adminId,
    action: 'iban.decrypt',
    targetType: 'payout_request',
    targetId: payoutId,
  });
  const { userId, ibanSnapshotEncrypted, accountHolder } = payout;
  return { iban: await vault.open(ibanSnapshotEncrypted, { userId, payoutId }), accountHolder };
}

type Decision = z.output<typeof DecidePayoutInput>;

/** The payout, locked: of two admins deciding at once, the second one sees what the first has done. */
async function lockPayout(tx: Tx, payoutId: string): Promise<PayoutRequest> {
  await tx.$queryRaw`select id from public.payout_requests where id = ${payoutId}::uuid for update`;
  const payout = await tx.payoutRequest.findUnique({ where: { id: payoutId } });
  if (!payout) throw new ApiError(404, 'not_found');
  return payout;
}

/** What a decision writes into the row. */
function changeOf(decision: Decision, now: Date): Prisma.PayoutRequestUncheckedUpdateInput {
  switch (decision.action) {
    case 'approve':
      return { status: 'approved' };
    case 'mark_paid':
      return { status: 'paid', paidAt: now, bankReference: decision.bankReference ?? null };
    case 'reject':
      return { status: 'rejected', rejectReason: decision.reason };
  }
}

const RESULTS = { approve: 'approved', mark_paid: 'paid', reject: 'rejected' } as const;
const ENDS = {
  paid: { kind: 'payout_paid', lines: payoutPaidLines },
  rejected: { kind: 'payout_rejected', lines: payoutRejectedLines },
} as const;

/** The money that was set aside: out to the bank, or back to its owner. A unique index allows only one of them. */
async function postEnd(tx: Tx, payout: PayoutRequest, end: keyof typeof ENDS, adminId: string) {
  const { kind, lines } = ENDS[end];
  const isWritten = await post(tx, {
    kind,
    idempotencyKey: `${kind}:${payout.id}`,
    payoutRequestId: payout.id,
    createdBy: adminId,
    lines: lines(payout.userId, payout.amountCzk),
  });
  if (!isWritten) throw new Error('the money of a payout has gone somewhere already');
}

/**
 * One step of § 6.3. An admin who may not decide about their own payout would
 * be refused here, by `payout.userId === adminId`; so far they may.
 */
async function decide(tx: Tx, adminId: string, payoutId: string, decision: Decision) {
  const payout = await lockPayout(tx, payoutId);
  const status = RESULTS[decision.action];
  if (!canTransitionPayout(payout.status, status)) throw new ApiError(409, 'invalid_state');
  const now = new Date();
  await tx.payoutRequest.update({
    where: { id: payoutId },
    data: { ...changeOf(decision, now), decidedBy: adminId, decidedAt: now },
    select: { id: true },
  });
  if (status !== 'approved') await postEnd(tx, payout, status, adminId);
  // Neither the reason nor the reference: they are in the payout.
  await writeAudit(tx, {
    actorId: adminId,
    action: `payout.${decision.action}`,
    targetType: 'payout_request',
    targetId: payoutId,
    data: { from: payout.status, amountCzk: payout.amountCzk },
  });
  return status;
}

/** `POST /admin/payouts/{id}/decision`, once per idempotency key; returns the payout as it is after it. */
export async function decidePayout(
  { prisma, onChange }: PayoutDeps,
  { adminId, key, payoutId }: { adminId: string; key: string; payoutId: string },
  decision: Decision,
): Promise<AdminPayout> {
  const { payout, decided } = await withSystemContext(prisma, async (tx) => {
    const decided: Exclude<PayoutStatus, 'requested'>[] = [];
    await idempotently(
      tx,
      {
        userId: adminId,
        key,
        route: 'POST /admin/payouts/{payoutId}/decision',
        input: { ...decision, payoutId },
      },
      PayoutRef,
      async () => {
        decided.push(await decide(tx, adminId, payoutId, decision));
        return { payoutId };
      },
    );
    return { payout: await getPayout(tx, payoutId), decided };
  });
  decided.forEach((status) => {
    onChange({ payoutId, status });
  });
  return payout;
}
