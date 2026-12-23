import { payoutRequestedLines, salePaidLines, saleReleasedLines, type LedgerLine } from '@solecheck/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testPrisma } from '../../test/db.ts';
import { createUser } from '../../test/fixtures.ts';
import { withRequestContext, withSystemContext, type Tx } from '../db/request-context.ts';
import { InsufficientBalanceError, post, postAll, type Posting } from './post.ts';

/** plan.md M6.1: the ledger under solecheck_app, with everything the database adds to it. */
describe('wallet ledger', () => {
  const prisma = testPrisma(12);
  let seller: string;

  beforeAll(async () => {
    seller = (await createUser(prisma)).id;
  });
  afterAll(() => prisma.$disconnect());

  const inSystem = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);
  const key = () => `test:${crypto.randomUUID()}`;
  const sale = (sellerId: string, totalCzk: number, idempotencyKey = key()): Posting => ({
    kind: 'sale_paid',
    idempotencyKey,
    lines: salePaidLines({ sellerId, totalCzk, feeCzk: 0 }),
  });

  async function balancesOf(ownerId: string | null) {
    const rows = await inSystem((tx) => tx.ledgerAccount.findMany({ where: { ownerId } }));
    return Object.fromEntries(rows.map(({ kind, balanceCzk }) => [kind, Number(balanceCzk)]));
  }

  /** The cached balance is what the entries say, for every account of these owners. */
  async function expectCacheRight(ownerIds: readonly string[]) {
    const wrong = await inSystem(
      (tx) => tx.$queryRaw`
        select a.id from public.ledger_accounts a
        where a.owner_id = any(${[...ownerIds]}::uuid[]) and a.balance_czk <> (
          select coalesce(sum(e.amount_czk), 0) from public.ledger_entries e where e.account_id = a.id)`,
    );
    expect(wrong).toEqual([]);
  }

  it('opens accounts on first use and moves the balances with the entries', async () => {
    const before = await balancesOf(null);
    expect(await inSystem((tx) => post(tx, sale(seller, 2_600)))).toBe(true);
    expect(await balancesOf(seller)).toEqual({ seller_pending: 2_600 });
    expect((await balancesOf(null)).external_stripe).toBe((before.external_stripe ?? 0) - 2_600);
    await inSystem((tx) =>
      post(tx, {
        kind: 'sale_released',
        idempotencyKey: key(),
        lines: saleReleasedLines({ sellerId: seller, totalCzk: 2_600, feeCzk: 0 }),
      }),
    );
    expect(await balancesOf(seller)).toEqual({ seller_pending: 0, seller_available: 2_600 });
    await expectCacheRight([seller]);
  });

  it('writes an event once, also when it comes ten times at once', async () => {
    const { id } = await createUser(prisma);
    const posting = sale(id, 1_100);
    const written = await Promise.all(Array.from({ length: 10 }, () => inSystem((tx) => post(tx, posting))));
    expect(written.filter(Boolean)).toHaveLength(1);
    expect(await inSystem((tx) => post(tx, posting))).toBe(false);
    expect(await balancesOf(id)).toEqual({ seller_pending: 1_100 });
  });

  it('writes the event after all when the first attempt is rolled back', async () => {
    const { id } = await createUser(prisma);
    const posting = sale(id, 700);
    await expect(
      inSystem(async (tx) => {
        await post(tx, posting);
        throw new Error('something else failed');
      }),
    ).rejects.toThrow('something else failed');
    expect(await balancesOf(id)).toEqual({});
    expect(await inSystem((tx) => post(tx, posting))).toBe(true);
    expect(await balancesOf(id)).toEqual({ seller_pending: 700 });
  });

  it('loses nothing when many postings meet on the same accounts, in any order', async () => {
    const people = await Promise.all([1, 2, 3].map(() => createUser(prisma)));
    const ids = people.map(({ id }) => id);
    const rounds = Array.from({ length: 24 }, (_, i) => {
      const order = i % 2 === 0 ? ids : [...ids].reverse();
      return order.map((id) => sale(id, 200 + i));
    });
    await Promise.all(rounds.map((postings) => inSystem((tx) => postAll(tx, postings))));
    const expected = rounds.reduce((sum, _, i) => sum + 200 + i, 0);
    for (const id of ids) expect(await balancesOf(id)).toEqual({ seller_pending: expected });
    await expectCacheRight(ids);
  });

  it('never takes more than the seller has, however many try', async () => {
    const { id } = await createUser(prisma);
    await inSystem((tx) =>
      postAll(tx, [
        sale(id, 1_000),
        {
          kind: 'sale_released',
          idempotencyKey: `z:${key()}`,
          lines: saleReleasedLines({ sellerId: id, totalCzk: 1_000, feeCzk: 0 }),
        },
      ]),
    );
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        inSystem((tx) =>
          post(tx, {
            kind: 'payout_requested',
            idempotencyKey: key(),
            lines: payoutRequestedLines(id, 600),
          }),
        ),
      ),
    );
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toBeInstanceOf(InsufficientBalanceError);
    }
    expect(await balancesOf(id)).toEqual({
      seller_pending: 0,
      seller_available: 400,
      seller_payout_reserved: 600,
    });
  });

  it('is stopped by the database as well, were the code to forget', async () => {
    const { id } = await createUser(prisma);
    await inSystem((tx) => post(tx, sale(id, 300)));
    await expect(
      inSystem((tx) =>
        tx.ledgerAccount.updateMany({ where: { ownerId: id }, data: { balanceCzk: { decrement: 301n } } }),
      ),
    ).rejects.toThrow(/ledger_accounts_seller_balance_ck/);
  });

  it('refuses an unbalanced posting before it writes anything', async () => {
    const idempotencyKey = key();
    const lines: LedgerLine[] = [
      { account: { kind: 'external_stripe', ownerId: null }, amountCzk: -100 },
      { account: { kind: 'seller_pending', ownerId: seller }, amountCzk: 101 },
    ];
    await expect(inSystem((tx) => post(tx, { kind: 'adjustment', idempotencyKey, lines }))).rejects.toThrow(
      /sum to 0/,
    );
    expect(await inSystem((tx) => tx.ledgerTransaction.count({ where: { idempotencyKey } }))).toBe(0);
  });

  it('may be written by the system only and read by its seller', async () => {
    const [mine, other] = await Promise.all([createUser(prisma), createUser(prisma)]);
    await inSystem((tx) => postAll(tx, [sale(mine.id, 500), sale(other.id, 900)]));
    const me = { kind: 'user', userId: mine.id, role: 'customer' } as const;

    await expect(withRequestContext(prisma, me, (tx) => post(tx, sale(mine.id, 1)))).rejects.toThrow(
      /row-level security/,
    );
    const changed = await withRequestContext(prisma, me, (tx) =>
      tx.ledgerAccount.updateMany({ data: { balanceCzk: 1_000_000n } }),
    );
    expect(changed.count).toBe(0);

    const seen = await withRequestContext(prisma, me, async (tx) => ({
      accounts: await tx.ledgerAccount.findMany({ select: { ownerId: true, balanceCzk: true } }),
      entries: await tx.ledgerEntry.findMany({ select: { amountCzk: true } }),
      transactions: await tx.ledgerTransaction.count(),
    }));
    expect(seen).toEqual({
      accounts: [{ ownerId: mine.id, balanceCzk: 500n }],
      entries: [{ amountCzk: 500n }],
      transactions: 1,
    });
  });
});
