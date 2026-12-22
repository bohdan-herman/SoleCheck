import type { AppPrismaClient } from '../server/db/client.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { registerUser } from './auth.ts';

export type Person = { token: string; id: string };

/** A signed-in user with a confirmed e-mail, as selling needs (§ 10.2). */
export async function signedIn(
  prisma: AppPrismaClient,
  { role = 'customer', emailVerified = true }: { role?: 'customer' | 'admin'; emailVerified?: boolean } = {},
): Promise<Person> {
  const { token, session } = await registerUser();
  await withSystemContext(prisma, (tx) =>
    tx.user.update({ where: { id: session.user.id }, data: { role, emailVerified } }),
  );
  return { token, id: session.user.id };
}
