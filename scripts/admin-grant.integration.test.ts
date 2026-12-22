import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inSystemTransaction } from '../prisma/seed/db.ts';
import { AdminGrantRefused, grantAdmin } from './admin-role.ts';

/** plan.md M1.7 against the local Docker Postgres. */
const OWNER = process.env.DATABASE_URL ?? '';
// The Worker's runtime role (local-only credentials of docker-compose / wrangler.jsonc).
const RUNTIME = 'postgresql://solecheck_app:solecheck_app_local@localhost:56532/solecheck';
const SCRIPT = join(import.meta.dirname, 'admin-grant.ts');

function runScript(args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    cwd: import.meta.dirname,
    env: { PATH: process.env.PATH ?? '', ...env },
  });
}

describe('admin:grant', () => {
  const owner = new pg.Client({ connectionString: OWNER });
  const email = `admin-${crypto.randomUUID()}@example.test`;
  let userId = '';

  async function system<Row extends pg.QueryResultRow>(sql: string, params: unknown[]) {
    return (await inSystemTransaction(owner, () => owner.query<Row>(sql, params))).rows;
  }

  beforeAll(async () => {
    await owner.connect();
    const [row] = await system<{ id: string }>(
      `insert into public.users (email, name, terms_accepted_at, terms_version)
       values ($1, 'Budoucí Admin', now(), 'draft-1') returning id`,
      [email],
    );
    userId = row?.id ?? '';
  });
  afterAll(() => owner.end());

  it('explains its usage without an argument', () => {
    const result = runScript([], { DATABASE_URL: OWNER });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage: pnpm admin:grant <email>');
  });

  it('refuses the runtime role (solecheck_app)', async () => {
    const runtime = new pg.Client({ connectionString: RUNTIME });
    await runtime.connect();
    try {
      await expect(grantAdmin(runtime, email)).rejects.toThrow(AdminGrantRefused);
    } finally {
      await runtime.end();
    }
    const result = runScript([email], { DATABASE_URL: RUNTIME });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('owner connection');
    expect(result.stderr).not.toContain('solecheck_app_local');
  });

  it('grants the role, writes audit_log without personal data, and prints no address', async () => {
    const result = runScript([email.toUpperCase()], { DATABASE_URL: OWNER });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(email);
    const [user] = await system<{ role: string }>('select role from public.users where id = $1', [userId]);
    expect(user?.role).toBe('admin');
    const audit = await system<{ actor_id: string | null; action: string; data: unknown }>(
      `select actor_id, action, data from public.audit_log where target_type = 'user' and target_id = $1`,
      [userId],
    );
    expect(audit).toEqual([
      {
        actor_id: null,
        action: 'user.role_changed',
        data: { from: 'customer', to: 'admin', via: 'admin-grant' },
      },
    ]);
    expect(JSON.stringify(audit)).not.toContain(email);
  });

  it('is idempotent and reports an unknown address', async () => {
    expect(await grantAdmin(owner, email)).toBe('already_admin');
    await expect(grantAdmin(owner, 'nobody@example.test')).rejects.toThrow('no live account');
    const audit = await system<{ n: string }>(
      `select count(*) as n from public.audit_log where target_id = $1`,
      [userId],
    );
    expect(audit[0]?.n).toBe('1');
  });
});
