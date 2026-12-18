import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { testPrisma } from '../../test/db.ts';
import type { AppPrismaClient } from './client.ts';
import { withRequestContext, withSystemContext, type Tx } from './request-context.ts';

const USER_A = '0193f0a0-0000-7000-8000-00000000000a';
const USER_B = '0193f0a0-0000-7000-8000-00000000000b';

const Settings = z.object({
  userId: z.string().nullable(),
  role: z.string().nullable(),
  actor: z.string().nullable(),
  pid: z.number(),
});

async function settings(db: AppPrismaClient | Tx) {
  const rows = await db.$queryRaw<unknown[]>`
    select nullif(current_setting('app.user_id', true), '') as "userId",
           nullif(current_setting('app.role', true), '') as "role",
           nullif(current_setting('app.actor', true), '') as "actor",
           pg_backend_pid() as pid`;
  return Settings.parse(rows[0]);
}

const NOTHING = { userId: null, role: null, actor: null };

describe('withRequestContext (architecture.md § 10.4)', () => {
  const prisma = testPrisma(1);
  afterAll(() => prisma.$disconnect());

  it('sets app.user_id and app.role inside the transaction only, gone after COMMIT', async () => {
    const inside = await withRequestContext(
      prisma,
      { kind: 'user', userId: USER_A, role: 'customer' },
      (tx) => settings(tx),
    );
    const after = await settings(prisma);

    expect(inside).toMatchObject({ userId: USER_A, role: 'customer', actor: null });
    expect(after.pid).toBe(inside.pid); // the same pooled connection …
    expect(after).toMatchObject(NOTHING); // … sees no actor
  });

  it('clears the settings after a ROLLBACK as well', async () => {
    let pid = 0;
    await expect(
      withRequestContext(prisma, { kind: 'user', userId: USER_A, role: 'admin' }, async (tx) => {
        pid = (await settings(tx)).pid;
        throw new Error('handler failed');
      }),
    ).rejects.toThrow('handler failed');

    const after = await settings(prisma);
    expect(after.pid).toBe(pid);
    expect(after).toMatchObject(NOTHING);
  });

  it('sets nothing for an anonymous request', async () => {
    await withRequestContext(prisma, { kind: 'user', userId: USER_A, role: 'customer' }, (tx) =>
      settings(tx),
    );
    expect(await withRequestContext(prisma, { kind: 'anonymous' }, (tx) => settings(tx))).toMatchObject(
      NOTHING,
    );
  });

  it('keeps concurrent requests apart', async () => {
    const pool = testPrisma(2);
    try {
      const [a, b] = await Promise.all([
        withRequestContext(pool, { kind: 'user', userId: USER_A, role: 'customer' }, (tx) => settings(tx)),
        withRequestContext(pool, { kind: 'user', userId: USER_B, role: 'admin' }, (tx) => settings(tx)),
      ]);
      expect(a).toMatchObject({ userId: USER_A, role: 'customer' });
      expect(b).toMatchObject({ userId: USER_B, role: 'admin' });
    } finally {
      await pool.$disconnect();
    }
  });

  it('rejects a malformed actor before touching the database', async () => {
    await expect(
      withRequestContext(
        prisma,
        { kind: 'user', userId: "x', true); drop table public.users; --", role: 'customer' },
        (tx) => settings(tx),
      ),
    ).rejects.toThrow();
    expect(await settings(prisma)).toMatchObject(NOTHING);
  });
});

describe('withSystemContext', () => {
  const prisma = testPrisma(1);
  afterAll(() => prisma.$disconnect());

  it('marks the transaction as system work and leaves no trace after COMMIT', async () => {
    const inside = await withSystemContext(prisma, (tx) => settings(tx));
    expect(inside).toMatchObject({ userId: null, role: null, actor: 'system' });
    expect(await settings(prisma)).toMatchObject(NOTHING);
  });
});
