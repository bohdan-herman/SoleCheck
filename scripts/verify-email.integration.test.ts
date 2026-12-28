import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inSystemTransaction } from '../prisma/seed/db.ts';
import { devDatabaseUrl, DevDatabaseRefused } from './dev-database.ts';
import { markEmailVerified } from './verify-email.ts';

/** plan.md M1.2: `pnpm dev:verify-email` against the local Docker Postgres as the owner. */
const LOCAL = process.env.DATABASE_URL ?? '';
const SCRIPT = join(import.meta.dirname, 'dev-verify-email.ts');

function runScript(args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    // No .env in this working directory: only what the test passes.
    cwd: import.meta.dirname,
    env: { PATH: process.env.PATH ?? '', ...env },
  });
}

describe('devDatabaseUrl', () => {
  it('accepts the local database and listed development hosts', () => {
    expect(devDatabaseUrl({ DATABASE_URL: LOCAL })).toBe(LOCAL);
    const neonDev = 'postgresql://owner:secret@ep-dev-123.eu-central-1.aws.neon.tech/solecheck';
    expect(
      devDatabaseUrl({ DATABASE_URL: neonDev, DEV_DATABASE_HOSTS: 'ep-dev-123.eu-central-1.aws.neon.tech' }),
    ).toBe(neonDev);
  });

  it('refuses production, unlisted hosts and a missing URL without echoing the URL', () => {
    const prod = 'postgresql://owner:secret@ep-prod-9.eu-central-1.aws.neon.tech/solecheck';
    for (const env of [
      { APP_ENV: 'production', DATABASE_URL: LOCAL },
      { DATABASE_URL: prod },
      { DATABASE_URL: prod, DEV_DATABASE_HOSTS: 'ep-dev-123.eu-central-1.aws.neon.tech' },
      {},
    ]) {
      expect(() => devDatabaseUrl(env)).toThrow(DevDatabaseRefused);
      try {
        devDatabaseUrl(env);
      } catch (error) {
        expect(String(error)).not.toContain('secret');
      }
    }
  });
});

describe('dev:verify-email', () => {
  const client = new pg.Client({ connectionString: LOCAL });
  const email = `verify-${crypto.randomUUID()}@example.test`;

  beforeAll(async () => {
    await client.connect();
    await inSystemTransaction(client, () =>
      client.query(
        `insert into public.users (email, name, terms_accepted_at, terms_version)
         values ($1, 'Testovací Uživatel', now(), 'draft-1')`,
        [email],
      ),
    );
  });
  afterAll(() => client.end());

  async function verified(): Promise<boolean> {
    const rows = await inSystemTransaction(client, () =>
      client.query<{ email_verified: boolean }>('select email_verified from public.users where email = $1', [
        email,
      ]),
    );
    return rows.rows[0]?.email_verified ?? false;
  }

  it('refuses to run with APP_ENV=production and changes nothing', () => {
    const result = runScript([email], { APP_ENV: 'production', DATABASE_URL: LOCAL });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('refused');
    return expect(verified()).resolves.toBe(false);
  });

  it('refuses a database that is not listed as development', () => {
    const elsewhere = new URL(LOCAL);
    elsewhere.hostname = 'db.example.test';
    const result = runScript([email], { APP_ENV: 'preview', DATABASE_URL: elsewhere.href });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('refused');
    expect(result.stderr).not.toContain('solecheck_owner_local');
  });

  it('explains its usage without an argument', () => {
    const result = runScript([], { DATABASE_URL: LOCAL });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage');
  });

  it('verifies the address (in any case) and prints no address', async () => {
    const result = runScript([email.toUpperCase()], { APP_ENV: 'development', DATABASE_URL: LOCAL });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(email);
    expect(await verified()).toBe(true);
    expect(await markEmailVerified(client, 'nobody@example.test')).toBe(0);
  });
});
