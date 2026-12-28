import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';

export type Quota = { max: number; windowMs: number };

/**
 * Takes one from a budget of `max` in any `windowMs`: null, or the seconds
 * until the next one is free when it is spent. One row in `auth_verifications`
 * for each, expiring with the window. An advisory lock serialises parallel
 * requests for the same budget.
 */
export async function takeQuota(
  prisma: AppPrismaClient,
  identifier: string,
  { max, windowMs }: Quota,
): Promise<number | null> {
  const now = new Date();
  return withSystemContext(prisma, async (tx) => {
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${identifier}))`;
    await tx.authVerification.deleteMany({ where: { identifier, expiresAt: { lte: now } } });
    const taken = await tx.authVerification.findMany({
      where: { identifier },
      orderBy: { expiresAt: 'desc' },
      take: max,
      select: { expiresAt: true },
    });
    const nextToExpire = taken[max - 1];
    if (nextToExpire) return Math.ceil((nextToExpire.expiresAt.getTime() - now.getTime()) / 1000);
    await tx.authVerification.create({
      data: { identifier, value: 'quota', expiresAt: new Date(now.getTime() + windowMs) },
    });
    return null;
  });
}

/** Makes the budget whole again. */
export async function returnQuota(prisma: AppPrismaClient, identifier: string): Promise<void> {
  await withSystemContext(prisma, (tx) => tx.authVerification.deleteMany({ where: { identifier } }));
}

export function quotaSpent(retryAfterSeconds: number): ApiError {
  return new ApiError(429, 'rate_limited', undefined, undefined, retryAfterSeconds);
}
