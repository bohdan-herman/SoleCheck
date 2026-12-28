import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';

export type Quota = { max: number; windowMs: number };

/**
 * Takes one from a budget of `max` in any `windowMs`; false when it is spent.
 * One row in `auth_verifications` for each, expiring with the window. An
 * advisory lock serialises parallel requests for the same budget.
 */
export async function takeQuota(
  prisma: AppPrismaClient,
  identifier: string,
  { max, windowMs }: Quota,
): Promise<boolean> {
  const now = new Date();
  return withSystemContext(prisma, async (tx) => {
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${identifier}))`;
    await tx.authVerification.deleteMany({ where: { identifier, expiresAt: { lte: now } } });
    if ((await tx.authVerification.count({ where: { identifier } })) >= max) return false;
    await tx.authVerification.create({
      data: { identifier, value: 'quota', expiresAt: new Date(now.getTime() + windowMs) },
    });
    return true;
  });
}
