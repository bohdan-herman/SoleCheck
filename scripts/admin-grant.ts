/**
 * `pnpm admin:grant <email>` (plan.md M1.7, architecture.md § 10.4): makes the
 * account with this e-mail an admin and writes audit_log. Works only with the
 * owner DATABASE_URL (.env or the environment), which only the author holds.
 * The address is not printed.
 */
import { existsSync } from 'node:fs';
import pg from 'pg';
import { AdminGrantRefused, grantAdmin } from './admin-role.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

const email = process.argv[2];
if (!email?.includes('@')) {
  console.error('usage: pnpm admin:grant <email>');
  process.exit(2);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('refused: DATABASE_URL is not set (see .env.example)');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const result = await grantAdmin(client, email);
  console.log(result === 'granted' ? 'admin role granted' : 'the account is already an admin');
} catch (error) {
  if (!(error instanceof AdminGrantRefused)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
