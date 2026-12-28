import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { runCron } from '../../test/cron.ts';
import { testPrisma } from '../../test/db.ts';
import { signedIn, type Person } from '../../test/sellers.ts';
import { catchLogs } from '../../test/wallet.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { deleteExpired, EXPIRING_TABLES, inBatches, type ExpiringTable } from './expired-rows.ts';
import { nightlyKey, onceANight } from './nightly.ts';
import { STATE_KEY } from './orphaned-media.ts';
import { nightOf } from './reconcile-ledger.ts';
import { runJobs } from './run.ts';

/**
 * architecture.md §§ 5.10, 5.16, 10.3. The database is shared, and what is old
 * in it is not ours to delete: every deletion here is taken back.
 */
const prisma = testPrisma(4);
let person: Person;
beforeAll(async () => {
  person = await signedIn(prisma);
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

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** Older than anything in the database, so that it is the first to go. */
const ANCIENT = Date.now() / DAY;

type Rows = { add: (tx: Tx, id: string, at: Date) => Promise<unknown>; ids: (tx: Tx) => Promise<string[]> };
const TEST = `cleanup-${crypto.randomUUID()}`;

/** One row of each table with its time, and which of them are there. */
const ROWS: Record<ExpiringTable, Rows> = {
  idempotency_keys: {
    add: (tx, key, createdAt) =>
      tx.idempotencyKey.create({
        data: { userId: person.id, key, route: TEST, requestHash: '0'.repeat(64), createdAt },
      }),
    ids: async (tx) => (await tx.idempotencyKey.findMany({ where: { route: TEST } })).map(({ key }) => key),
  },
  stripe_events: {
    add: (tx, id, receivedAt) => tx.stripeEvent.create({ data: { id, type: TEST, receivedAt } }),
    ids: async (tx) => (await tx.stripeEvent.findMany({ where: { type: TEST } })).map(({ id }) => id),
  },
  auth_verifications: {
    add: (tx, value, expiresAt) =>
      tx.authVerification.create({ data: { identifier: TEST, value, expiresAt } }),
    ids: async (tx) =>
      (await tx.authVerification.findMany({ where: { identifier: TEST } })).map(({ value }) => value),
  },
  auth_sessions: {
    add: (tx, token, expiresAt) =>
      tx.authSession.create({ data: { userId: person.id, token, userAgent: TEST, expiresAt } }),
    ids: async (tx) =>
      (await tx.authSession.findMany({ where: { userAgent: TEST } })).map(({ token }) => token),
  },
};

/** How long a row is kept, from its time. */
const KEPT_FOR: Record<ExpiringTable, number> = {
  idempotency_keys: DAY,
  stripe_events: 90 * DAY,
  auth_verifications: DAY,
  auth_sessions: 0,
};

describe.each(EXPIRING_TABLES)('%s', (name) => {
  const { add, ids } = ROWS[name];
  const ago = (ms: number) => new Date(Date.now() - ms);

  it('loses what is too old, and nothing younger', async () => {
    await undone(async (tx) => {
      await add(tx, 'old', ago(KEPT_FOR[name] + HOUR));
      await add(tx, 'young', ago(KEPT_FOR[name] - HOUR));
      // More than there can be in the database of a developer.
      await deleteExpired(tx, name, 1_000_000);
      expect(await ids(tx)).toEqual(['young']);
      await deleteExpired(tx, name, 1_000_000);
      expect(await ids(tx)).toEqual(['young']);
    });
  });

  it('goes by batches from the oldest', async () => {
    await undone(async (tx) => {
      for (const n of [3, 1, 2]) await add(tx, String(n), ago((ANCIENT - n) * DAY));
      expect(await deleteExpired(tx, name, 2)).toBe(2);
      expect(await ids(tx)).toEqual(['3']);
    });
  });

  it('is not held up by another run that has just the same rows', async () => {
    await undone(async (tx) => {
      const first = await deleteExpired(tx, name, 1_000_000);
      // Its transaction is still open; whoever waited for it would end with an error after four seconds.
      await undone(async (other) => {
        expect(await deleteExpired(other, name, 1_000_000)).toBe(0);
      });
      expect(first).toBeGreaterThanOrEqual(0);
    });
  });
});

describe('inBatches', () => {
  it('ends with the first batch that is not full', async () => {
    const left = [10, 10, 4, 10];
    const result = await inBatches(() => Promise.resolve(left.shift() ?? 0), { batch: 10, maxBatches: 9 });
    expect(result).toEqual({ removed: 24, isDone: true });
    expect(left).toEqual([10]);
  });

  it('leaves the rest for the next run', async () => {
    const remove = vi.fn(() => Promise.resolve(10));
    expect(await inBatches(remove, { batch: 10, maxBatches: 3 })).toEqual({ removed: 30, isDone: false });
    expect(remove).toHaveBeenCalledTimes(3);
  });
});

describe('onceANight', () => {
  const night = new Date('2026-05-05T03:00:00Z');
  const hoursLater = (hours: number) => new Date(night.getTime() + hours * HOUR);

  it('goes on in the next runs until the work is done, and then waits for the next night', async () => {
    const answers = [false, false, true, true];
    const work = vi.fn(() => Promise.resolve(answers.shift() ?? true));
    for (let run = 0; run < 10; run += 1) await onceANight(env.CACHE, 'test-a', work, night);
    expect(work).toHaveBeenCalledTimes(3);
    await onceANight(env.CACHE, 'test-a', work, hoursLater(22));
    expect(work).toHaveBeenCalledTimes(3);
    await onceANight(env.CACHE, 'test-a', work, hoursLater(23));
    expect(work).toHaveBeenCalledTimes(4);
  });

  it('comes back to work that has failed', async () => {
    const work = vi.fn().mockRejectedValueOnce(new Error('the database is away')).mockResolvedValue(true);
    await expect(onceANight(env.CACHE, 'test-b', work, night)).rejects.toThrow();
    await onceANight(env.CACHE, 'test-b', work, night);
    await onceANight(env.CACHE, 'test-b', work, night);
    expect(work).toHaveBeenCalledTimes(2);
  });
});

describe('Cron', () => {
  it('has every one of these jobs, and none of them runs twice a night', async () => {
    const asked = vi.spyOn(env.CACHE, 'get');
    const logs = catchLogs();
    await runCron({ CACHE: env.CACHE });
    const keys = asked.mock.calls.map(([key]) => key);
    for (const name of EXPIRING_TABLES) expect(keys).toContain(nightlyKey(name));
    expect(keys).toContain(STATE_KEY);
    expect(await env.CACHE.get(nightlyKey('auth_sessions'))).toBe(nightOf(new Date()));
    expect(logs.join('\n')).not.toMatch(/expired_rows_removed|orphaned_media_removed|job_failed/);
  });

  it('goes on with the next job when one fails, and says which', async () => {
    const logs = catchLogs();
    const done: string[] = [];
    await runJobs([
      ['broken', () => Promise.reject(Object.assign(new Error('R2 is away'), { code: 'P2028' }))],
      ['next', async () => void done.push('next')],
    ]);
    expect(done).toEqual(['next']);
    expect(logs.map((line) => JSON.parse(line) as unknown)).toEqual([
      { level: 'error', event: 'job_failed', cron: 'broken', errorName: 'Error', errorCode: 'P2028' },
    ]);
  });
});
