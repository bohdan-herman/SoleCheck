import type { AuthSession } from '@solecheck/contracts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import { getMe } from './me.ts';
import { signSessionToken } from './tokens.ts';

/**
 * The `AuthSession` answer for a session Better Auth has just created
 * (register, login, Google exchange). Runs as the system: the caller has just
 * proven who they are, but no request actor exists yet.
 */
export async function issueAuthSession(
  prisma: AppPrismaClient,
  secret: string,
  sessionToken: string,
): Promise<AuthSession> {
  const { session, user } = await withSystemContext(prisma, async (tx) => {
    const row = await tx.authSession.findUnique({
      where: { token: sessionToken },
      select: { userId: true, expiresAt: true },
    });
    if (!row) throw new Error('the new session is missing');
    return { session: row, user: await getMe(tx, row.userId) };
  });
  return {
    token: await signSessionToken(sessionToken, secret),
    expiresAt: session.expiresAt.toISOString(),
    user,
  };
}
