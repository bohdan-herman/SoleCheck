// Shared ESLint rules for every package (ESLint 10 flat config). Each app's
// eslint.config.mjs extends these; ESLint picks the config nearest to a file.
import js from '@eslint/js';
import { globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/** Security bans (architecture.md § 10.4: parameterised queries only; no eval, no raw HTML). */
const securityRules = {
  'no-restricted-properties': [
    'error',
    { property: '$queryRawUnsafe', message: 'SQL injection risk: use the $queryRaw tagged template.' },
    { property: '$executeRawUnsafe', message: 'SQL injection risk: use the $executeRaw tagged template.' },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
      message: 'XSS risk: render text with React escaping.',
    },
  ],
  'no-eval': 'error',
  'no-new-func': 'error',
};

export const ignores = globalIgnores([
  '**/node_modules/',
  '**/dist/',
  '**/.wrangler/',
  '**/.expo/',
  '**/coverage/',
  'apps/api/src/generated/',
  'apps/api/worker-configuration.d.ts',
  'apps/mobile/expo-env.d.ts',
  'docs/',
  'mockups/',
  // Designer's zone: kept exactly as delivered (type-checked and tested, not linted).
  'design/tokens.ts',
  'design/tokens.test.ts',
  'prisma/migrations/',
]);

/** typescript-eslint `strict` with type information for the files of `tsconfigRootDir`. */
export function typescript(tsconfigRootDir) {
  return [
    js.configs.recommended,
    ...tseslint.configs.strictTypeChecked,
    {
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir } },
      rules: {
        ...securityRules,
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
        '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      },
    },
    {
      files: ['**/*.{ts,tsx,mts,cts}'],
      rules: {
        '@typescript-eslint/no-non-null-assertion': 'error',
        '@typescript-eslint/consistent-type-imports': 'error',
      },
    },
    // Async mocks mirror async APIs without awaiting anything.
    { files: ['**/*.test.{ts,tsx}'], rules: { '@typescript-eslint/require-await': 'off' } },
    { files: ['**/*.{js,mjs,cjs}'], ...tseslint.configs.disableTypeChecked },
  ];
}
