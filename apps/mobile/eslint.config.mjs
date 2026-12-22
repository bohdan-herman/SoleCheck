import { defineConfig } from 'eslint/config';
import expoConfig from 'eslint-config-expo/flat.js';
import { ignores, typescript } from '../../eslint.shared.mjs';

export default defineConfig([
  ignores,
  ...expoConfig,
  // After Expo's config so the typescript-eslint parser (with type information) wins.
  ...typescript(import.meta.dirname),
  // eslint-plugin-react cannot detect the React version under ESLint 10.
  { settings: { react: { version: '19.3' } } },
  {
    // Metro does not tree-shake: the package root bundles every Lucide icon.
    files: ['src/**/*.{ts,tsx}', 'app/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'lucide-react-native',
              message: 'Import icons from src/ui/icons.ts (one module per icon).',
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  {
    files: ['*.config.js', 'jest.setup.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { module: 'writable', require: 'readonly', __dirname: 'readonly' },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]);
