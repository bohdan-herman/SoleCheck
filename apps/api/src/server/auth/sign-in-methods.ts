import { AuthProvider, type Me } from '@solecheck/contracts';
import { z } from 'zod';
import type { Tx } from '../db/request-context.ts';

export type SignInMethods = Pick<Me, 'providers' | 'hasPassword'>;

const Row = z.object({ userId: z.uuid(), providers: z.array(z.string()), hasPassword: z.boolean() });

/**
 * How each of the people signs in. RLS leaves `auth_accounts` to the system,
 * so that a password hash never gets into a query on behalf of a user;
 * `app.sign_in_methods` (migration 0022) tells the person and administrators
 * just this much. Anybody else gets nothing about them.
 */
export async function getSignInMethods(
  tx: Tx,
  userIds: readonly string[],
): Promise<ReadonlyMap<string, SignInMethods>> {
  const rows = z.array(Row).parse(
    await tx.$queryRaw`
      select u.id as "userId", m.providers, m.has_password as "hasPassword"
      from unnest(${[...userIds]}::uuid[]) as u(id) cross join lateral app.sign_in_methods(u.id) m`,
  );
  return new Map(
    rows.map(({ userId, providers, hasPassword }) => [
      userId,
      { hasPassword, providers: AuthProvider.options.filter((provider) => providers.includes(provider)) },
    ]),
  );
}
