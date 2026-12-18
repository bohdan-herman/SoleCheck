import { defineConfig } from 'eslint/config';
import { ignores, typescript } from './eslint.shared.mjs';

/**
 * packages/domain and packages/contracts run unchanged in the app, the Worker
 * and Node tests (architecture.md § 3), so they import nothing platform-bound.
 */
const platformFreePackages = {
  files: ['packages/domain/**/*.ts', 'packages/contracts/**/*.ts'],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['react', 'react-native', 'react-native/*', 'react-native-*', 'expo', 'expo-*', '@expo/*'],
            message: 'domain and contracts are platform-free: no React Native or Expo.',
          },
          { group: ['hono', 'hono/*'], message: 'domain and contracts are platform-free: no Hono.' },
          {
            group: ['@prisma/*', '**/generated/prisma/**'],
            message: 'domain and contracts are platform-free: no Prisma.',
          },
          {
            group: ['cloudflare:*', 'node:*'],
            message: 'domain and contracts are platform-free: no runtime modules.',
          },
        ],
      },
    ],
  },
};

export default defineConfig([ignores, ...typescript(import.meta.dirname), platformFreePackages]);
