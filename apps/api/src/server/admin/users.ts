import type { AdminUser, AdminUsersPage, AdminUsersQuery, UserRole } from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import { lockAdmins } from '../auth/admins.ts';
import { ME_SELECT, toMe } from '../auth/me.ts';
import { getSignInMethods, type SignInMethods } from '../auth/sign-in-methods.ts';
import { pageOf, Position, timeKey } from '../catalog/keyset.ts';
import { containing, whereAll } from '../catalog/sql.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { writeAudit } from './audit.ts';

/** Users and their roles (AD5, AD6). Routes let only admins in. */
const USER_SELECT = { ...ME_SELECT, deletedAt: true } as const satisfies Prisma.UserSelect;
type UserRow = Prisma.UserGetPayload<{ select: typeof USER_SELECT }>;

const toAdminUser = (row: UserRow, methods: ReadonlyMap<string, SignInMethods>): AdminUser => ({
  ...toMe(row, methods),
  deletedAt: row.deletedAt?.toISOString() ?? null,
});

/** From the newest account. The role is written out, so that the planner can prove the partial index (0017). */
export function buildUserKeys(
  { q, role, limit }: Pick<AdminUsersQuery, 'q' | 'role' | 'limit'>,
  at: Position | null,
): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (role === 'admin') conditions.push(Prisma.sql`u.role = 'admin'`);
  if (role === 'customer') conditions.push(Prisma.sql`u.role = 'customer'`);
  if (q !== undefined) {
    const pattern = containing(q.toLowerCase());
    conditions.push(Prisma.sql`(lower(u.email) like ${pattern} or lower(u.name) like ${pattern})`);
  }
  if (at) conditions.push(Prisma.sql`(u.created_at, u.id) < (${at.key}::timestamptz, ${at.id}::uuid)`);
  return Prisma.sql`
    select u.id, ${timeKey(Prisma.sql`u.created_at`)} as key
    from public.users u ${whereAll(conditions)}
    order by u.created_at desc, u.id desc limit ${limit + 1}`;
}

/** `GET /admin/users`. */
export async function listUsers(tx: Tx, query: AdminUsersQuery): Promise<AdminUsersPage> {
  const { rows, nextCursor } = await pageOf(query, async (at) =>
    z.array(Position).parse(await tx.$queryRaw(buildUserKeys(query, at))),
  );
  const users = await tx.user.findMany({
    where: { id: { in: rows.map(({ id }) => id) } },
    select: USER_SELECT,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  const methods = await getSignInMethods(
    tx,
    users.map(({ id }) => id),
  );
  return { items: users.map((user) => toAdminUser(user, methods)), nextCursor };
}

/**
 * `GET /admin/users/{id}`. Orders are the user's purchases, and as in their
 * own list only those that were paid (design.md § 6.8).
 */
export async function getUser(tx: Tx, userId: string): Promise<AdminUser> {
  const row = await tx.user.findUnique({ where: { id: userId }, select: USER_SELECT });
  if (!row) throw new ApiError(404, 'not_found');
  return {
    ...toAdminUser(row, await getSignInMethods(tx, [userId])),
    listingsCount: await tx.listing.count({ where: { sellerId: userId } }),
    ordersCount: await tx.order.count({ where: { buyerId: userId, paymentStatus: { not: 'pending' } } }),
  };
}

/** The live ones of the users, locked in the order of their ids, with the role each has now. */
async function lockUsers(tx: Tx, ids: readonly string[]): Promise<ReadonlyMap<string, UserRole>> {
  await tx.$queryRaw`
    select 1 from public.users where id = any(${[...ids]}::uuid[]) order by id for no key update`;
  const users = await tx.user.findMany({
    where: { id: { in: [...ids] }, deletedAt: null },
    select: { id: true, role: true },
  });
  return new Map(users.map(({ id, role }) => [id, role]));
}

/**
 * `PUT /admin/users/{id}/role`; the role counts from the next request of the
 * user. Whoever asks is locked too and has to be an admin still: nobody may
 * change their own role, so an admin always stays (architecture.md § 10.4),
 * also when two of them demote each other at the same time.
 */
export async function setUserRole(
  prisma: AppPrismaClient,
  { adminId, userId, role }: { adminId: string; userId: string; role: UserRole },
): Promise<{ user: AdminUser; isChanged: boolean }> {
  if (userId === adminId) throw new ApiError(409, 'own_role');
  return withSystemContext(prisma, async (tx) => {
    await lockAdmins(tx);
    const roles = await lockUsers(tx, [adminId, userId]);
    if (roles.get(adminId) !== 'admin') throw new ApiError(403, 'forbidden');
    const from = roles.get(userId);
    if (from === undefined) throw new ApiError(404, 'not_found');
    const isChanged = from !== role;
    if (isChanged) {
      await tx.user.update({ where: { id: userId }, data: { role }, select: { id: true } });
      await writeAudit(tx, {
        actorId: adminId,
        action: 'user.role_change',
        targetType: 'user',
        targetId: userId,
        data: { from, to: role },
      });
    }
    return { user: await getUser(tx, userId), isChanged };
  });
}
