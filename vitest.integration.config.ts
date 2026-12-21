import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env')) process.loadEnvFile('.env');

/**
 * Node integration tests of repository scripts (seeds) against the local Docker
 * Postgres as the owner (DATABASE_URL). `pnpm test:integration` runs them
 * before the API's workerd integration tests.
 */
export default defineConfig({
  test: {
    name: 'integration-node',
    environment: 'node',
    include: ['prisma/**/*.integration.test.ts', 'scripts/**/*.integration.test.ts'],
    fileParallelism: false,
  },
});
