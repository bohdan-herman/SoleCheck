/**
 * Prisma 7 CLI configuration (ADR-04). The datasource is the OWNER connection,
 * used only by Prisma Migrate and the seeds from a developer machine or CI —
 * never at runtime (the Worker connects as `solecheck_app` through
 * Hyperdrive). Prisma 7 does not load `.env` by itself. The URL may be empty
 * for `prisma generate`, which needs no database.
 */
import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
    // Only `migrate dev` and `migrate diff --from-migrations` need a shadow
    // database; `migrate deploy` and `migrate status` run without one.
    ...(process.env.SHADOW_DATABASE_URL ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL } : {}),
  },
});
