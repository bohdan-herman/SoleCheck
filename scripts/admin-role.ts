import type pg from 'pg';
import { inSystemTransaction } from '../prisma/seed/db.ts';

/**
 * The first administrator (architecture.md § 10.4): later roles are changed by
 * an admin in the app. Only the owner connection may do this; every grant is
 * recorded in audit_log without personal data (user id and roles only).
 */
export class AdminGrantRefused extends Error {
  override readonly name = 'AdminGrantRefused';
}

/** Refuses any connection that does not own the tables (e.g. the Worker's solecheck_app). */
export async function assertTableOwner(client: pg.ClientBase): Promise<void> {
  const { rows } = await client.query<{ owner: boolean }>(
    `select pg_get_userbyid(relowner) = current_user as owner
       from pg_class where oid = 'public.users'::regclass`,
  );
  if (rows[0]?.owner !== true) {
    throw new AdminGrantRefused('refused: DATABASE_URL must be the owner connection, not the runtime role');
  }
}

export type GrantResult = 'granted' | 'already_admin';

export async function grantAdmin(client: pg.ClientBase, email: string): Promise<GrantResult> {
  await assertTableOwner(client);
  const address = email.trim().toLowerCase();
  return inSystemTransaction(client, async () => {
    const { rows } = await client.query<{ id: string; role: string }>(
      `select id, role from public.users where lower(email) = $1 and deleted_at is null for update`,
      [address],
    );
    const user = rows[0];
    if (!user) throw new AdminGrantRefused('no live account with this e-mail');
    if (user.role === 'admin') return 'already_admin';
    await client.query(`update public.users set role = 'admin', updated_at = now() where id = $1`, [user.id]);
    await client.query(
      `insert into public.audit_log (actor_id, action, target_type, target_id, data)
       values (null, 'user.role_changed', 'user', $1, $2)`,
      [user.id, JSON.stringify({ from: user.role, to: 'admin', via: 'admin-grant' })],
    );
    return 'granted';
  });
}
