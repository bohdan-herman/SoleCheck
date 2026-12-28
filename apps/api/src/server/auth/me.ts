import type { Me, UpdateMeInput } from '@solecheck/contracts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { getSignInMethods, type SignInMethods } from './sign-in-methods.ts';

/** What the `Me` DTO (api.yaml) takes from the user's own row; the ways to sign in come on top. */
export const ME_SELECT = {
  id: true,
  email: true,
  emailVerified: true,
  name: true,
  phone: true,
  role: true,
  createdAt: true,
} as const;

type MeRow = Omit<Me, 'createdAt' | keyof SignInMethods> & { createdAt: Date };

export function toMe(row: MeRow, methods: ReadonlyMap<string, SignInMethods>): Me {
  const own = methods.get(row.id);
  if (!own) throw new Error('the ways to sign in are not for this reader');
  return {
    id: row.id,
    email: row.email,
    emailVerified: row.emailVerified,
    name: row.name,
    phone: row.phone,
    role: row.role,
    ...own,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The live (not deleted) user `userId`; 401 if it is gone, since only a session points here. */
export async function getMe(tx: Tx, userId: string): Promise<Me> {
  const row = await tx.user.findFirst({ where: { id: userId, deletedAt: null }, select: ME_SELECT });
  if (!row) throw new ApiError(401, 'unauthenticated');
  return toMe(row, await getSignInMethods(tx, [userId]));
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
