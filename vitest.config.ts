import { defineConfig } from 'vitest/config';

/**
 * Node unit tests of the shared packages and repository scripts. The API runs
 * its own Vitest projects inside workerd (apps/api/vitest*.config.ts), the
 * mobile app uses jest-expo, and design/tokens.test.ts runs under `node --test`
 * (its package's own `test` script).
 */
export default defineConfig({
  test: {
    name: 'unit',
    environment: 'node',
    include: [
      'packages/*/src/**/*.test.ts',
      'scripts/**/*.test.ts',
      'prisma/**/*.test.ts',
      'load/**/*.test.ts',
    ],
    exclude: ['**/*.integration.test.ts', '**/node_modules/**'],
  },
});
