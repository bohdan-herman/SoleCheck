/**
 * `pnpm dev:verify-email <email>` (plan.md M1.2, architecture.md § 10.2):
 * confirms a test user's e-mail on the local or the Neon `dev` database.
 * Refuses production (APP_ENV, and any database host that is not loopback or
 * listed in DEV_DATABASE_HOSTS). Connects as the owner (DATABASE_URL, .env).
 * The address is not printed.
 */
import { existsSync } from 'node:fs';
import pg from 'pg';
import { devDatabaseUrl, DevDatabaseRefused } from './dev-database.ts';
import { markEmailVerified } from './verify-email.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

const email = process.argv[2];
if (!email?.includes('@')) {
  console.error('usage: pnpm dev:verify-email <email>');
  process.exit(2);
}

let url: string;
try {
  url = devDatabaseUrl(process.env);
} catch (error) {
  if (!(error instanceof DevDatabaseRefused)) throw error;
  console.error(error.message);
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const changed = await markEmailVerified(client, email);
  console.log(changed === 1 ? 'e-mail verified' : 'no live account with this e-mail');
  process.exitCode = changed === 1 ? 0 : 1;
} finally {
  await client.end();
}
