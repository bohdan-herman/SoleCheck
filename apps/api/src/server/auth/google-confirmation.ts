import { getOAuthState } from 'better-auth/api';
import { z } from 'zod';

/**
 * A sign-in with Google that only confirms who is there, before the account is
 * deleted (architecture.md § 10.5). The person may pick any Google account in
 * the browser; one that is not the user's must neither make a new account nor
 * be linked to one.
 */
const Confirmation = z.object({ reauthUserId: z.uuid() });

/** Kept by Better Auth with its OAuth state, in the database, until Google sends the browser back. */
export const confirmationOf = (reauthUserId: string): z.infer<typeof Confirmation> => ({ reauthUserId });

/** Our own refusal between the callback and `/complete`; no library code has this name. */
export const NOT_THE_CONFIRMED_USER = 'not_the_confirmed_user';

type Candidate = {
  user: { id?: string | undefined };
  source: { action: string; method: string };
};

/**
 * `user.validateUserInfo` of Better Auth: asked before it creates a user, links
 * an account or starts a session, so that a refusal leaves nothing behind.
 */
export async function refuseOtherThanConfirmed({ user, source }: Candidate) {
  if (source.method !== 'oauth') return undefined;
  const state: unknown = await getOAuthState();
  // An ordinary sign-in.
  if (typeof state !== 'object' || state === null || !('reauthUserId' in state)) return undefined;
  const { reauthUserId } = Confirmation.parse(state);
  const isConfirmed = source.action === 'sign-in' && user.id === reauthUserId;
  return isConfirmed ? undefined : { error: NOT_THE_CONFIRMED_USER };
}
