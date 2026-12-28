import type { Quota } from './quota.ts';
import { sha256Base64Url } from './tokens.ts';

/**
 * Wrong passwords for one address, from wherever they come: the limit per IP
 * does not stop whoever has many of them. The window is short, because
 * somebody else's guessing locks the owner out as well.
 */
export const LOGIN_FAILURES = { max: 10, windowMs: 15 * 60_000 } as const satisfies Quota;

/** By a hash of the address and for any address, so that 429 does not tell which ones have an account. */
export async function loginFailuresOf(email: string): Promise<string> {
  return `login-failure:${await sha256Base64Url(email.toLowerCase())}`;
}
