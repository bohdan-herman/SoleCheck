import type { AppPrismaClient } from '../db/client.ts';
import { takeQuota, type Quota } from './quota.ts';
import { sha256Base64Url } from './tokens.ts';

/** At most 3 mails per address in any 15 minutes (architecture.md § 10.2). */
export const MAIL_QUOTA = { max: 3, windowMs: 15 * 60_000 } as const satisfies Quota;

/**
 * Takes one mail from the address's quota; false when it is spent. Keyed by a
 * hash of the address and counted for every address asked for, existing or
 * not, so the answer reveals nothing.
 */
export async function takeMailQuota(prisma: AppPrismaClient, email: string): Promise<boolean> {
  return takeQuota(prisma, `mail-quota:${await sha256Base64Url(email.toLowerCase())}`, MAIL_QUOTA);
}
