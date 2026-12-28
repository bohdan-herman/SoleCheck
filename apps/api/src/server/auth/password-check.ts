import { verifyPassword } from 'better-auth/crypto';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { takeQuota, type Quota } from './quota.ts';

/**
 * Of one signed-in person, from any address: whoever has stolen a session must
 * not be able to guess the password with it (architecture.md § 10.5). The same
 * numbers as for the codes from e-mails.
 */
export const PASSWORD_ATTEMPTS = { max: 5, windowMs: 15 * 60_000 } as const satisfies Quota;

export const passwordAttemptsOf = (userId: string) => `password-attempt:${userId}`;

/** The account with a password, or null when the person signs in only with Google. */
export async function findPassword(
  prisma: AppPrismaClient,
  userId: string,
): Promise<{ accountId: string; hash: string } | null> {
  const account = await withSystemContext(prisma, (tx) =>
    tx.authAccount.findFirst({
      where: { userId, providerId: 'credential', password: { not: null } },
      select: { id: true, password: true },
    }),
  );
  return account?.password ? { accountId: account.id, hash: account.password } : null;
}

/**
 * Whether a signed-in person knows their password. An attempt is taken before
 * the check, so that parallel ones count as well; the right password gives
 * them all back. 429 once they are spent, also for the right one.
 */
export async function isPasswordOf(
  prisma: AppPrismaClient,
  userId: string,
  { hash, password }: { hash: string; password: string },
): Promise<boolean> {
  const attempts = passwordAttemptsOf(userId);
  if (!(await takeQuota(prisma, attempts, PASSWORD_ATTEMPTS))) {
    throw new ApiError(429, 'rate_limited', undefined, undefined, PASSWORD_ATTEMPTS.windowMs / 1000);
  }
  if (!(await verifyPassword({ hash, password }))) return false;
  await withSystemContext(prisma, (tx) =>
    tx.authVerification.deleteMany({ where: { identifier: attempts } }),
  );
  return true;
}
