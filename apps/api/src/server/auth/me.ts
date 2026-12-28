import { AuthProvider, type Me, type UpdateMeInput } from '@solecheck/contracts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';

/**
 * The `Me` DTO (api.yaml): the user's own row plus which sign-in methods the
 * account has. The password hash is never selected: `hasPassword` is a
 * filtered count.
 */
export const ME_SELECT = {
  id: true,
  email: true,
  emailVerified: true,
  name: true,
  phone: true,
  role: true,
  createdAt: true,
  accounts: { select: { providerId: true } },
  _count: { select: { accounts: { where: { providerId: 'credential', password: { not: null } } } } },
} as const;

type MeRow = {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  phone: string | null;
  role: Me['role'];
  createdAt: Date;
  accounts: { providerId: string }[];
  _count: { accounts: number };
};

export function toMe(row: MeRow): Me {
  const providers = new Set<AuthProvider>();
  for (const { providerId } of row.accounts) {
    const provider = AuthProvider.safeParse(providerId);
    if (provider.success) providers.add(provider.data);
  }
  return {
    id: row.id,
    email: row.email,
    emailVerified: row.emailVerified,
    name: row.name,
    phone: row.phone,
    role: row.role,
    hasPassword: row._count.accounts > 0,
    providers: AuthProvider.options.filter((p) => providers.has(p)),
    createdAt: row.createdAt.toISOString(),
  };
}

/** The live (not deleted) user `userId`; 401 if it is gone, since only a session points here. */
export async function getMe(tx: Tx, userId: string): Promise<Me> {
  const row = await tx.user.findFirst({ where: { id: userId, deletedAt: null }, select: ME_SELECT });
  if (!row) throw new ApiError(401, 'unauthenticated');
  return toMe(row);
}

/**
 * `PATCH /me`: name and phone of the caller's own row. The row is the
 * caller's by construction (`id = ctx.userId`, and RLS checks it again); the
 * input schema is strict, so `role` or `email` never reach this point.
 */
export async function updateMe(tx: Tx, userId: string, input: UpdateMeInput): Promise<Me> {
  const data = {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.phone === undefined ? {} : { phone: input.phone }),
  };
  const { count } = await tx.user.updateMany({ where: { id: userId, deletedAt: null }, data });
  if (count === 0) throw new ApiError(401, 'unauthenticated');
  return getMe(tx, userId);
}
