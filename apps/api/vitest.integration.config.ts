import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineProject } from 'vitest/config';
import { TEST_BINDINGS, TEST_QUEUE_CONSUMERS } from './vitest.shared.ts';

/**
 * API tests inside workerd against the local Docker Postgres as solecheck_app
 * (Hyperdrive localConnectionString). Run by `pnpm test:integration` after
 * `pnpm db:up && pnpm db:deploy`. Files run one after another: they share the
 * database.
 */
export default defineProject({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      remoteBindings: false,
      miniflare: { bindings: TEST_BINDINGS, queueConsumers: TEST_QUEUE_CONSUMERS },
    }),
  ],
  test: {
    name: 'integration',
    setupFiles: ['./src/test/no-network.ts'],
    include: ['src/**/*.integration.test.ts', 'test/**/*.integration.test.ts'],
    fileParallelism: false,
    // Races are repeated and people registered (password hashing): on a busy machine 5 s is not enough.
    testTimeout: 20_000,
    hookTimeout: 40_000,
  },
});
