import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/** plan.md M0.2: lint forbids platform imports in packages/domain and packages/contracts. */
const eslint = new ESLint({ cwd: new URL('..', import.meta.url).pathname });

async function restrictedImports(filePath: string, source: string): Promise<number> {
  const [result] = await eslint.lintText(source, { filePath });
  return result?.messages.filter((m) => m.ruleId === 'no-restricted-imports').length ?? 0;
}

const FORBIDDEN = [
  "import { View } from 'react-native';",
  "import { Hono } from 'hono';",
  "import { PrismaPg } from '@prisma/adapter-pg';",
  "import type { Prisma } from '@prisma/client';",
];

describe('platform-free packages', () => {
  for (const file of ['packages/domain/src/money.ts', 'packages/contracts/src/common.ts']) {
    for (const source of FORBIDDEN) {
      it(`${file} rejects ${source}`, async () => {
        expect(await restrictedImports(file, `${source}\nexport {};\n`)).toBe(1);
      });
    }

    it(`${file} may import zod`, async () => {
      expect(await restrictedImports(file, "import { z } from 'zod';\nexport const s = z.string();\n")).toBe(
        0,
      );
    });
  }
});
