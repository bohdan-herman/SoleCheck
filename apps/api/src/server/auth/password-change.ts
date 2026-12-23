import type { ChangePasswordInput } from '@solecheck/contracts';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { withSystemContext } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import type { RequestServices } from '../services.ts';
import type { AuthContext } from './context.ts';
import { assertStrongPassword } from './password-policy.ts';

/**
 * `POST /auth/password/change` (U9a): the current session stays valid, every
 * other session of the user is revoked (architecture.md § 10.2). Written here
 * rather than with Better Auth's change-password, which also replaces the
 * current session and would break the 204 contract (the app keeps its token).
 * Hashing is Better Auth's scrypt (node:crypto in workerd).
 */
export async function changePassword(
  services: RequestServices,
  ctx: AuthContext,
  input: ChangePasswordInput,
): Promise<void> {
  const account = await withSystemContext(services.prisma, (tx) =>
    tx.authAccount.findFirst({
      where: { userId: ctx.userId, providerId: 'credential' },
      select: { id: true, password: true },
    }),
  );
  if (!account?.password) throw new ApiError(422, 'no_password');
  if (!(await verifyPassword({ hash: account.password, password: input.currentPassword }))) {
    throw new ApiError(422, 'invalid_credentials');
  }
  assertStrongPassword(input.newPassword);
  const hash = await hashPassword(input.newPassword);
  await withSystemContext(services.prisma, async (tx) => {
    await tx.authAccount.update({ where: { id: account.id }, data: { password: hash } });
    await tx.authSession.deleteMany({ where: { userId: ctx.userId, id: { not: ctx.sessionId } } });
    // Nor do notifications go on to devices that have just been signed out. This one registers again.
    await tx.pushToken.deleteMany({ where: { userId: ctx.userId } });
  });
  // This device's socket as well: it comes back at once with a new ticket, the others cannot get one.
  await services.delivery.hub.disconnectAll(ctx.userId);
}
