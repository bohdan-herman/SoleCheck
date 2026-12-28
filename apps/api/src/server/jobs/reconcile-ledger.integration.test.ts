import { Badges } from '@solecheck/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bodyOf, get } from '../../test/chat.ts';
import { testPrisma } from '../../test/db.ts';
import { runCron } from '../../test/orders.ts';
import { signedIn, type Person } from '../../test/sellers.ts';
import { catchLogs, earn } from '../../test/wallet.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { getBadges } from '../notify/badges.ts';
import { checkBooks, nightOf, reconcileLedger } from './reconcile-ledger.ts';

/**
 * plan.md M6.7. The ledger is shared with every other test and cannot be
 * deleted from, so what is broken here is broken in a transaction that never
 * commits, and results are compared with what was there before.
 */
const prisma = testPrisma(6);
let seller: Person;
let admin: Person;

beforeAll(async () => {
  [seller, admin] = await Promise.all([signedIn(prisma), signedIn(prisma, { role: 'admin' })]);
  await earn(prisma, seller.id, { available: 5_000 });
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

class Undo extends Error {}

/** Everything `fn` does is taken back. */
async function undone(fn: (tx: Tx) => Promise<void>): Promise<void> {
  await expect(
    withSystemContext(prisma, async (tx) => {
      await fn(tx);
      throw new Undo();
    }),
  ).rejects.toThrow(Undo);
}

const available = (tx: Tx, change: number) =>
  tx.ledgerAccount.update({
    where: { ownerId_kind: { ownerId: seller.id, kind: 'seller_available' } },
    data: { balanceCzk: { increment: change } },
  });

/** Long before SoleCheck: such a night is never the latest one, which the admins see. */
const someOldNight = () => new Date(Date.UTC(1000, 0, 1 + Math.floor(Math.random() * 300_000), 12));

const rowOf = (now: Date) =>
  withSystemContext(prisma, (tx) => tx.ledgerCheck.findUnique({ where: { night: new Date(nightOf(now)) } }));

describe('nightOf', () => {
  it('starts at 2:00 UTC', () => {
    expect(nightOf(new Date('2026-03-12T01:59:59Z'))).toBe('2026-03-11');
    expect(nightOf(new Date('2026-03-12T02:00:00Z'))).toBe('2026-03-12');
    expect(nightOf(new Date('2026-03-13T01:55:00Z'))).toBe('2026-03-12');
  });
});

describe('checkBooks', () => {
  it('finds a balance that is not the sum of its entries, and a total that is not 0', async () => {
    await undone(async (tx) => {
      const before = await checkBooks(tx);
      await available(tx, 1);
      expect(await checkBooks(tx)).toEqual({ accounts: before.accounts + 1, total: before.total + 1n });
      await available(tx, -1);
      expect(await checkBooks(tx)).toEqual(before);
    });
  });

  it('finds an account that should have entries and has none', async () => {
    await undone(async (tx) => {
      const before = await checkBooks(tx);
      await tx.ledgerAccount.create({
        data: { ownerId: admin.id, kind: 'seller_available', balanceCzk: 700 },
      });
      expect((await checkBooks(tx)).accounts).toBe(before.accounts + 1);
    });
  });

  it('sees nothing wrong in money that is moving at the same time, and does not hold it up', async () => {
    const before = await withSystemContext(prisma, checkBooks);
    const people = await Promise.all([signedIn(prisma), signedIn(prisma)]);
    const seen = await Promise.all(
      Array.from({ length: 20 }, async () => {
        await Promise.all(people.map(({ id }) => earn(prisma, id, { available: 1_000 })));
        return withSystemContext(prisma, checkBooks);
      }),
    );
    for (const books of seen) expect(books).toEqual(before);
  });

  it('keeps no posting waiting while its transaction is open', async () => {
    await undone(async (tx) => {
      await checkBooks(tx);
      await earn(prisma, seller.id, { available: 100 });
    });
  });
});

describe('reconcileLedger', () => {
  it('checks a night once, however many runs there are, and says so once', async () => {
    const logs = catchLogs();
    const now = someOldNight();
    await Promise.all([1, 2, 3].map(() => reconcileLedger(prisma, now)));
    const first = await rowOf(now);
    expect(first).not.toBeNull();
    await reconcileLedger(prisma, now);
    expect(await rowOf(now)).toEqual(first);
    const lines = logs.filter((line) => /ledger_(mismatch|reconciled)/.test(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(
      first?.mismatches ? `"event":"ledger_mismatch","count":${first.mismatches}` : 'ledger_reconciled',
    );
  });

  it('catches up with any later run of the same night', async () => {
    const noon = someOldNight();
    const lateEvening = new Date(noon.getTime() + 11 * 60 * 60_000);
    await reconcileLedger(prisma, lateEvening);
    expect(await rowOf(noon)).not.toBeNull();
  });

  it('is one of the jobs of the Cron', async () => {
    catchLogs();
    await runCron();
    expect(await rowOf(new Date())).not.toBeNull();
  });
});

describe('GET /me/badges', () => {
  it('tells the admins, and nobody else, what the latest night has found', async () => {
    await undone(async (tx) => {
      await tx.ledgerCheck.create({ data: { night: new Date('2998-01-01'), mismatches: 9 } });
      await tx.ledgerCheck.create({ data: { night: new Date('2999-01-01'), mismatches: 4 } });
      expect((await getBadges(tx, admin.id, 'admin')).adminQueues?.ledgerMismatches).toBe(4);
      expect((await getBadges(tx, seller.id, 'customer')).adminQueues).toBeNull();
    });
    const badges = async ({ token }: Person) =>
      Badges.parse(await bodyOf(await get('/me/badges', token), 'get', '/me/badges')).adminQueues;
    expect((await badges(admin))?.ledgerMismatches).toEqual(expect.any(Number));
    expect(await badges(seller)).toBeNull();
  });
});
