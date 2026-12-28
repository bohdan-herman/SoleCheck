import type { DeleteMeInput } from '@solecheck/contracts';
import { OPEN_ORDER_STATUSES, OPEN_PAYOUT_STATUSES } from '@solecheck/domain';
import { writeAudit } from '../admin/audit.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { announceListing } from '../listings/announce.ts';
import { takeDownListings, type TakenDown } from '../listings/take-down.ts';
import { removeListingObjects } from '../media/storage.ts';
import { forgetVisibility } from '../media/visibility.ts';
import { ApiError } from '../security/errors.ts';
import type { RequestServices } from '../services.ts';
import { lockAdmins } from './admins.ts';
import type { AuthContext } from './context.ts';
import { findPassword, isPasswordOf, passwordAttemptsOf } from './password-check.ts';

/** How old a sign-in with Google may be to stand for the password (architecture.md § 10.5). */
export const FRESH_SIGN_IN_MS = 10 * 60_000;

/** What everybody sees instead of the name from now on (D2-14). */
export const DELETED_USER_NAME = 'Smazaný uživatel';

type Media = { bucket: R2Bucket; cache: KVNamespace };

/**
 * An account with a password proves itself with it, also when Google is linked
 * as well. One without: its session comes from Google, and a new sign-in with
 * the same Google account makes a new session of the same user.
 */
async function reauthenticate(
  prisma: AppPrismaClient,
  { userId, sessionId }: AuthContext,
  { password }: DeleteMeInput,
): Promise<void> {
  const current = await findPassword(prisma, userId);
  if (current) {
    const isProven =
      password !== undefined && (await isPasswordOf(prisma, userId, { hash: current.hash, password }));
    if (!isProven) throw new ApiError(403, 'invalid_credentials');
    return;
  }
  const since = new Date(Date.now() - FRESH_SIGN_IN_MS);
  const fresh = await withSystemContext(prisma, (tx) =>
    tx.authSession.count({ where: { id: sessionId, userId, createdAt: { gte: since } } }),
  );
  if (fresh === 0) throw new ApiError(403, 'reauth_required');
}

/**
 * The user, locked so that nobody can write anything new for them (migration
 * 0019). 401 when the session has ended since the request came in: another
 * deletion was faster, or the password has been changed.
 */
async function lockSelf(
  tx: Tx,
  { userId, sessionId }: AuthContext,
): Promise<{ email: string; role: string }> {
  await tx.$queryRaw`select 1 from public.users where id = ${userId}::uuid for update`;
  const user = await tx.user.findFirst({
    where: { id: userId, deletedAt: null, sessions: { some: { id: sessionId } } },
    select: { email: true, role: true },
  });
  if (!user) throw new ApiError(401, 'unauthenticated');
  return user;
}

/**
 * Until the customer decides otherwise, SoleCheck never loses its last
 * administrator: nobody could make a new one in the app. To allow it, remove
 * this function, its call and the code `last_admin`.
 */
async function assertNotLastAdmin(tx: Tx, userId: string, role: string): Promise<void> {
  if (role !== 'admin') return;
  const others = await tx.user.count({ where: { role: 'admin', deletedAt: null, id: { not: userId } } });
  if (others === 0) throw new ApiError(409, 'last_admin');
}

/**
 * Bought or sold, and waiting for a payment, for a parcel or for a refund: an
 * order whose money is on its way back is not cancelled yet (`orders_refund_ck`).
 */
async function assertNoOpenOrders(tx: Tx, userId: string): Promise<void> {
  const open = await tx.order.count({
    where: {
      OR: [{ buyerId: userId }, { sellerId: userId }],
      status: { in: [...OPEN_ORDER_STATUSES] },
    },
  });
  if (open > 0) throw new ApiError(409, 'open_orders');
}

/** Every account of the person, not only the money they could ask for, and nothing on its way to the bank. */
async function assertEmptyWallet(tx: Tx, userId: string): Promise<void> {
  const accounts = await tx.$queryRaw<{ isEmpty: boolean }[]>`
    select balance_czk = 0 as "isEmpty" from public.ledger_accounts
    where owner_id = ${userId}::uuid order by id for update`;
  const openPayouts = await tx.payoutRequest.count({
    where: { userId, status: { in: [...OPEN_PAYOUT_STATUSES] } },
  });
  if (openPayouts > 0 || accounts.some(({ isEmpty }) => !isEmpty)) {
    throw new ApiError(409, 'wallet_not_empty');
  }
}

/** The kinds of codes Better Auth sends by e-mail; the address is a part of their key. */
const CODE_KINDS = ['email-verification', 'forget-password', 'sign-in', 'change-email'] as const;

async function anonymise(tx: Tx, userId: string, email: string): Promise<void> {
  await tx.authSession.deleteMany({ where: { userId } });
  await tx.authAccount.deleteMany({ where: { userId } });
  await tx.pushToken.deleteMany({ where: { userId } });
  await tx.payoutDetails.deleteMany({ where: { userId } });
  const codes = CODE_KINDS.map((kind) => `${kind}-otp-${email.toLowerCase()}`);
  await tx.authVerification.deleteMany({
    where: { identifier: { in: [...codes, passwordAttemptsOf(userId)] } },
  });
  await tx.user.update({
    where: { id: userId },
    data: {
      email: `deleted+${userId}@invalid`,
      emailVerified: false,
      name: DELETED_USER_NAME,
      phone: null,
      imageUrl: null,
      deletedAt: new Date(),
    },
    select: { id: true },
  });
}

/**
 * All or nothing, in one transaction. The locks follow the order of the rest
 * of the code, listings before users and users before accounts: a checkout of
 * a pair of this seller holds the listing and then needs the seller's row. The
 * lock of the user keeps out new listings, so whatever was added before it is
 * taken down in a second look.
 */
export async function eraseAccount(tx: Tx, ctx: AuthContext): Promise<TakenDown> {
  const { userId } = ctx;
  const known = await takeDownListings(tx, userId);
  await lockAdmins(tx);
  const { email, role } = await lockSelf(tx, ctx);
  await assertNotLastAdmin(tx, userId, role);
  const added = await takeDownListings(tx, userId);
  await assertNoOpenOrders(tx, userId);
  await assertEmptyWallet(tx, userId);
  await anonymise(tx, userId, email);
  await writeAudit(tx, { actorId: userId, action: 'user.delete', targetType: 'user', targetId: userId });
  return {
    deletedIds: [...known.deletedIds, ...added.deletedIds],
    withdrawnIds: [...known.withdrawnIds, ...added.withdrawnIds],
  };
}

/**
 * `DELETE /me`. What follows the commit never throws: the account is gone
 * whether or not a socket or R2 hears about it. Photos left behind have no
 * listing any more, which is how the nightly cleanup finds them.
 */
export async function deleteAccount(
  services: RequestServices,
  { bucket, cache }: Media,
  ctx: AuthContext,
  input: DeleteMeInput,
): Promise<void> {
  const { prisma, delivery } = services;
  await reauthenticate(prisma, ctx, input);
  const { deletedIds, withdrawnIds } = await withSystemContext(prisma, (tx) => eraseAccount(tx, ctx));
  await delivery.hub.disconnectAll(ctx.userId);
  await Promise.all(withdrawnIds.map((id) => forgetVisibility(cache, id)));
  for (const id of withdrawnIds) services.defer(announceListing(delivery, id));
  for (const id of deletedIds) services.defer(removeListingObjects(bucket, id));
}
