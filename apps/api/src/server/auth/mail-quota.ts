import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import { sha256Base64Url } from './tokens.ts';

/** At most 3 mails per address in any 15 minutes (architecture.md § 10.2). */
export const MAIL_QUOTA = { max: 3, windowMs: 15 * 60_000 } as const;

/**
 * Takes one mail from the address's quota; false when it is spent. One row in
 * `auth_verifications` per mail, expiring with the window, keyed by a hash of
 * the address. Counted for every address asked for, existing or not, so the
 * answer reveals nothing. An advisory lock serialises parallel requests for
 * the same address.
 */
export async function takeMailQuota(prisma: AppPrismaClient, email: string): Promise<boolean> {
  const identifier = `mail-quota:${await sha256Base64Url(email.toLowerCase())}`;
  const now = new Date();
  return withSystemContext(prisma, async (tx) => {
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${identifier}))`;
    await tx.authVerification.deleteMany({ where: { identifier, expiresAt: { lte: now } } });
    if ((await tx.authVerification.count({ where: { identifier } })) >= MAIL_QUOTA.max) return false;
    await tx.authVerification.create({
      data: { identifier, value: 'mail', expiresAt: new Date(now.getTime() + MAIL_QUOTA.windowMs) },
    });
    return true;
  });
}
