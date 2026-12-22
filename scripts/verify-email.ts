import type pg from 'pg';
import { inSystemTransaction } from '../prisma/seed/db.ts';

/**
 * Marks the e-mail of a test user as verified (D2-1: without an own domain,
 * Resend delivers only to the Resend account owner, so other test users
 * cannot receive their code). Also drops the pending verification code.
 * Returns how many live accounts were changed (0 or 1).
 */
export async function markEmailVerified(client: pg.ClientBase, email: string): Promise<number> {
  const address = email.trim().toLowerCase();
  return inSystemTransaction(client, async () => {
    const result = await client.query(
      `update public.users set email_verified = true, updated_at = now()
        where lower(email) = $1 and deleted_at is null`,
      [address],
    );
    await client.query('delete from public.auth_verifications where identifier = $1', [
      `email-verification-otp-${address}`,
    ]);
    return result.rowCount ?? 0;
  });
}
