import type { AppPrismaClient } from '../db/client.ts';
import { takeQuota, type Quota } from './quota.ts';
import { sha256Base64Url } from './tokens.ts';

/** At most 3 mails per address in any 15 minutes (architecture.md § 10.2). */
export const MAIL_QUOTA = { max: 3, windowMs: 15 * 60_000 } as const satisfies Quota;

/**
 * And 10 in any 24 hours. Each code may be tried 5 times, so this is also what
 * keeps somebody patient from guessing one: 50 guesses a day of a million.
 */
export const DAILY_MAIL_QUOTA = { max: 10, windowMs: 24 * 60 * 60_000 } as const satisfies Quota;

/**
 * Takes one mail from the address's quotas: null, or the seconds to wait when
 * one is spent. Keyed by a hash of the address and counted for every address
 * asked for, existing or not, so the answer reveals nothing.
 */
export async function takeMailQuota(prisma: AppPrismaClient, email: string): Promise<number | null> {
  const address = await sha256Base64Url(email.toLowerCase());
  // The short one first: a mail it refuses must not count for the day.
  return (
    (await takeQuota(prisma, `mail-quota:${address}`, MAIL_QUOTA)) ??
    (await takeQuota(prisma, `mail-quota-day:${address}`, DAILY_MAIL_QUOTA))
  );
}
