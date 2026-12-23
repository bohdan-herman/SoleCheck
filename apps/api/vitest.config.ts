import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineProject } from 'vitest/config';
import { TEST_BINDINGS, TEST_QUEUE_CONSUMERS } from './vitest.shared.ts';

/**
 * API tests inside workerd, no database (run by `pnpm test`). Remote bindings
 * are off: the AI binding would otherwise open a session to the Cloudflare
 * account; tests use AI_MODE=mock and never reach the network.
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
    name: 'api',
    setupFiles: ['./src/test/no-network.ts'],
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    exclude: ['src/**/*.integration.test.ts', 'test/**/*.integration.test.ts'],
  },
});
