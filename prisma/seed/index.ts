/**
 * `pnpm db:seed`            catalogue + development data (local / preview)
 * `pnpm db:seed --catalog`  catalogue only (the production seed, plan.md M8.7)
 *
 * Connects as the owner (DATABASE_URL from the environment or .env).
 */
import { existsSync } from 'node:fs';
import pg from 'pg';
import { assertDevSeedAllowed, seedDev } from './dev.seed.ts';
import { seedProducts } from './products.seed.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set (see .env.example)');
const appEnv = process.env.APP_ENV ?? 'development';
const catalogOnly = process.argv.includes('--catalog');
// Refuse before connecting: production gets the catalogue only, never a half-run seed.
if (!catalogOnly) assertDevSeedAllowed(appEnv);

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  console.log(`catalogue: ${await seedProducts(client)} models upserted`);
  if (!catalogOnly) console.log(`dev data: ${await seedDev(client, appEnv)} listings created`);
} finally {
  await client.end();
}
