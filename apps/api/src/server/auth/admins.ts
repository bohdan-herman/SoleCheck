import type { Tx } from '../db/request-context.ts';

/**
 * Held until the end of the transaction by whatever may take an administrator
 * away: a change of a role and the deletion of an account. Their row locks
 * alone would not meet when two administrators delete themselves at once.
 * Always before the lock of a user.
 */
export async function lockAdmins(tx: Tx): Promise<void> {
  await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('admins'))`;
}
