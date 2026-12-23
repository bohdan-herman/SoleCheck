import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  accountKey,
  assertBalanced,
  mustStayPositive,
  payoutPaidLines,
  payoutRejectedLines,
  payoutRequestedLines,
  salePaidLines,
  saleRefundedLines,
  saleReleasedLines,
  UnbalancedPostingError,
  type LedgerLine,
} from './ledger.ts';

/** The wallet in memory: refuses what the database would refuse, and then changes nothing. */
class Book {
  readonly balances = new Map<string, number>();

  post(lines: readonly LedgerLine[]): boolean {
    assertBalanced(lines);
    const after = lines.map(({ account, amountCzk }) => ({
      account,
      balance: (this.balances.get(accountKey(account)) ?? 0) + amountCzk,
    }));
    if (after.some(({ account, balance }) => mustStayPositive(account) && balance < 0)) return false;
    for (const { account, balance } of after) this.balances.set(accountKey(account), balance);
    return true;
  }

  of(kind: string, ownerId = ''): number {
    return this.balances.get(`${kind}:${ownerId}`) ?? 0;
  }
}

const sellerId = fc.constantFrom('ann', 'bob', 'eva');
const sale = fc
  .record({
    sellerId,
    totalCzk: fc.integer({ min: 200, max: 500_100 }),
    feeBps: fc.integer({ min: 0, max: 10_000 }),
  })
  .map(({ feeBps, ...rest }) => ({ ...rest, feeCzk: Math.floor(((rest.totalCzk - 100) * feeBps) / 10_000) }))
  // The whole price as a fee would leave the seller a line of 0 only without shipping.
  .filter(({ totalCzk, feeCzk }) => totalCzk > feeCzk);
const payout = fc.record({ sellerId, amountCzk: fc.integer({ min: 1, max: 500_000 }) });

const operation = fc.oneof(
  sale.map(salePaidLines),
  sale.map(saleReleasedLines),
  sale.map(saleRefundedLines),
  payout.map((p) => payoutRequestedLines(p.sellerId, p.amountCzk)),
  payout.map((p) => payoutRejectedLines(p.sellerId, p.amountCzk)),
  payout.map((p) => payoutPaidLines(p.sellerId, p.amountCzk)),
);

describe('ledger postings (architecture.md § 8)', () => {
  it('keeps the sum of all accounts at 0 and no seller below 0, whatever happens in what order', async () => {
    await fc.assert(
      fc.property(fc.array(operation, { maxLength: 60 }), (operations) => {
        const book = new Book();
        for (const lines of operations) {
          book.post(lines);
          const balances = [...book.balances];
          expect(balances.reduce((sum, [, balance]) => sum + balance, 0)).toBe(0);
          for (const [key, balance] of balances)
            if (!key.endsWith(':')) expect(balance).toBeGreaterThanOrEqual(0);
        }
      }),
    );
  });

  it('leaves nothing behind after a sale and its refund', async () => {
    await fc.assert(
      fc.property(sale, (s) => {
        const book = new Book();
        expect(book.post(salePaidLines(s))).toBe(true);
        expect(book.of('seller_pending', s.sellerId)).toBe(s.totalCzk - s.feeCzk);
        expect(book.of('platform_fees')).toBe(s.feeCzk);
        expect(book.post(saleRefundedLines(s))).toBe(true);
        expect([...book.balances.values()].every((balance) => balance === 0)).toBe(true);
      }),
    );
  });

  it('takes a sale from Stripe to the bank of the seller', () => {
    const book = new Book();
    const s = { sellerId: 'ann', totalCzk: 2_600, feeCzk: 0 };
    book.post(salePaidLines(s));
    book.post(saleReleasedLines(s));
    book.post(payoutRequestedLines('ann', 2_600));
    book.post(payoutRejectedLines('ann', 2_600));
    expect(book.of('seller_available', 'ann')).toBe(2_600);
    book.post(payoutRequestedLines('ann', 2_600));
    book.post(payoutPaidLines('ann', 2_600));
    expect(book.of('external_stripe')).toBe(-2_600);
    expect(book.of('external_bank')).toBe(2_600);
    expect(book.of('seller_payout_reserved', 'ann')).toBe(0);
  });

  it('makes no line for a fee of 0', () => {
    expect(salePaidLines({ sellerId: 'ann', totalCzk: 2_600, feeCzk: 0 })).toHaveLength(2);
    expect(salePaidLines({ sellerId: 'ann', totalCzk: 2_600, feeCzk: 100 })).toHaveLength(3);
  });

  it.each([
    ['does not sum to 0', [-100, 99]],
    ['has a fraction', [-100.5, 100.5]],
    ['has a zero', [0, 0]],
    ['is a single line', [100]],
    ['is empty', []],
    ['is not a number', [Number.NaN, 1]],
  ])('refuses a posting that %s', (_, amounts) => {
    const kinds = ['external_stripe', 'external_bank'] as const;
    const lines = amounts.map((amountCzk, i): LedgerLine => ({
      account: { kind: kinds[i] ?? 'platform_fees', ownerId: null },
      amountCzk,
    }));
    expect(() => {
      assertBalanced(lines);
    }).toThrow(UnbalancedPostingError);
  });

  it('refuses two lines on one account', () => {
    const account = { kind: 'platform_fees', ownerId: null } as const;
    expect(() => {
      assertBalanced([
        { account, amountCzk: 5 },
        { account, amountCzk: -5 },
      ]);
    }).toThrow(UnbalancedPostingError);
  });
});
