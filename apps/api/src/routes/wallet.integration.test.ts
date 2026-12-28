import {
  ApiErrorBody,
  PayoutDetails,
  Wallet,
  WalletTransactionsPage,
  type BankAccountInput,
} from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withSystemContext } from '../server/db/request-context.ts';
import { createIbanVault } from '../server/wallet/crypto.ts';
import { queryString } from '../test/api.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf, get } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { catchNews, decide, paidPurchase } from '../test/orders.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { mockStripe } from '../test/stripe.ts';
import { BANK_ACCOUNT, callWith, catchLogs, earn, IBAN, OTHER_ACCOUNT, OTHER_IBAN } from '../test/wallet.ts';

/** plan.md M6.3: a wallet is only its owner's, and an account number goes in but never out. */
const prisma = testPrisma(4);
let seller: Person;
let admin: Person;

beforeAll(async () => {
  admin = await signedIn(prisma, { role: 'admin' });
});
beforeEach(async () => {
  seller = await signedIn(prisma);
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

const walletFor = async ({ token }: Person) =>
  Wallet.parse(await bodyOf(await get('/wallet', token), 'get', '/wallet'));
async function movementsOf({ token }: Person, params: Record<string, string> = {}) {
  const res = await get(`/wallet/transactions?${queryString(params)}`, token);
  return WalletTransactionsPage.parse(await bodyOf(res, 'get', '/wallet/transactions'));
}
const save = ({ token }: Person, body: BankAccountInput | Record<string, unknown>) =>
  apiJson('/wallet/payout-details', body, { token, method: 'PUT' });
const saved = async (res: Response) =>
  PayoutDetails.parse(await bodyOf(res, 'put', '/wallet/payout-details'));
const errorOf = async (res: Response) => `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
const rowOf = ({ id }: Person) =>
  withSystemContext(prisma, (tx) => tx.payoutDetails.findUnique({ where: { userId: id } }));

const EMPTY = {
  pendingCzk: 0,
  availableCzk: 0,
  payoutReservedCzk: 0,
  payoutMinCzk: 200,
  hasPayoutDetails: false,
};

describe('GET /wallet', () => {
  it('is empty before the first sale, and looking at it creates nothing', async () => {
    expect(await walletFor(seller)).toEqual(EMPTY);
    expect(await movementsOf(seller)).toEqual({ items: [], nextCursor: null });
    const accounts = await withSystemContext(prisma, (tx) =>
      tx.ledgerAccount.count({ where: { ownerId: seller.id } }),
    );
    expect(accounts).toBe(0);
  });

  it('follows a sale from the payment to the delivery', async () => {
    const stripe = mockStripe();
    catchNews();
    const buyer = await signedIn(prisma);
    const { orderIds } = await paidPurchase(prisma, stripe, buyer, [[seller, 2_500]]);
    const orderId = orderIds[0] ?? '';
    expect(await walletFor(seller)).toEqual({ ...EMPTY, pendingCzk: 2_600 });
    await decide(`/orders/${orderId}/ship`, seller.token);
    await decide(`/orders/${orderId}/confirm-delivery`, buyer.token);
    expect(await walletFor(seller)).toEqual({ ...EMPTY, availableCzk: 2_600 });

    const { items } = await movementsOf(seller);
    // What was only moved inside the wallet is one line, not two that cancel each other.
    expect(items.map(({ kind, account, amountCzk }) => ({ kind, account, amountCzk }))).toEqual([
      { kind: 'sale_released', account: 'available', amountCzk: 2_600 },
      { kind: 'sale_paid', account: 'pending', amountCzk: 2_600 },
    ]);
    for (const item of items) expect(item).toMatchObject({ title: 'Prodej · Nike Dunk Low', orderId });
    // The buyer has paid, but has no wallet with it.
    expect(await walletFor(buyer)).toEqual(EMPTY);
    expect((await movementsOf(buyer)).items).toEqual([]);
  });

  it('gives the history page after page, each movement once', async () => {
    // Movements of one transaction have the same time: only the id tells them apart.
    for (let i = 1; i <= 3; i += 1) await earn(prisma, seller.id, { available: 100 * i, pending: 10 });
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await movementsOf(seller, { limit: '2', ...(cursor === null ? {} : { cursor }) });
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toHaveLength(6);
    expect(new Set(seen).size).toBe(6);
    expect(seen).toEqual((await movementsOf(seller)).items.map(({ id }) => id));
  });

  it('refuses a cursor that is not its own', async () => {
    const res = await get(`/wallet/transactions?${queryString({ cursor: 'abc' })}`, seller.token);
    expect(await errorOf(res)).toBe('400 validation_failed');
  });
});

describe('PUT /wallet/payout-details', () => {
  it('keeps the account encrypted and gives back only its end', async () => {
    expect(await errorOf(await get('/wallet/payout-details', seller.token))).toBe('404 not_found');
    const details = await saved(await save(seller, BANK_ACCOUNT));
    expect(details).toMatchObject({ ibanLast4: '5399', accountHolder: 'Jana Testovací' });
    const read = await get('/wallet/payout-details', seller.token);
    expect(await bodyOf(read, 'get', '/wallet/payout-details')).toEqual(details);
    expect((await walletFor(seller)).hasPayoutDetails).toBe(true);

    const row = await rowOf(seller);
    expect(row?.ibanEncrypted).toMatch(/^v1:[^:]+:[^:]+$/);
    expect(await createIbanVault(env).open(row?.ibanEncrypted ?? '', { userId: seller.id })).toBe(IBAN);
  });

  it('replaces the account that was there', async () => {
    await saved(await save(seller, BANK_ACCOUNT));
    const first = await rowOf(seller);
    expect(await saved(await save(seller, OTHER_ACCOUNT))).toMatchObject({
      ibanLast4: '8930',
      accountHolder: 'Jana Nová',
    });
    expect((await rowOf(seller))?.ibanEncrypted).not.toBe(first?.ibanEncrypted);
  });

  it('refuses a number with a mistake in it, and does not repeat it', async () => {
    const logs = catchLogs();
    const wrong = 'CZ65 0800 0000 1920 0014 5398';
    const res = await save(seller, { ...BANK_ACCOUNT, iban: wrong });
    const text = await res.clone().text();
    expect(await errorOf(res)).toBe('422 invalid_iban');
    expect(text).not.toMatch(/5398|1920/);
    expect(logs.join('\n')).not.toMatch(/5398|1920/);
    expect(await rowOf(seller)).toBeNull();
  });

  it.each([
    ['no IBAN', { accountHolder: 'Jana' }],
    ['one that is too short', { iban: 'CZ65', accountHolder: 'Jana' }],
    ['one that is too long', { iban: IBAN.padEnd(43, '0'), accountHolder: 'Jana' }],
    ['no holder', { iban: IBAN }],
    ['a holder of spaces', { iban: IBAN, accountHolder: '     ' }],
    ['something nobody knows', { ...BANK_ACCOUNT, bic: 'GIBACZPX' }],
  ])('refuses a body with %s, and does not repeat it', async (_, body) => {
    const res = await save(seller, body);
    const text = await res.clone().text();
    expect(await errorOf(res)).toBe('400 validation_failed');
    expect(text).not.toMatch(/CZ65|5399/);
    expect(await rowOf(seller)).toBeNull();
  });

  it('leaves no trace of the number in the logs or in the answer', async () => {
    const logs = catchLogs();
    const res = await save(seller, BANK_ACCOUNT);
    expect(res.headers.get('cache-control')).toBe('no-store');
    for (const text of [await res.text(), logs.join('\n')]) {
      expect(text).not.toMatch(/CZ65|0800|1920|20001453/);
    }
    expect(logs.join('\n')).not.toContain('Jana');
  });

  it.each([
    ['missing', undefined],
    ['of a wrong length', btoa('test-only-short-key')],
  ])('saves nothing with a key that is %s; the rest of the wallet works', async (_, key) => {
    await saved(await save(seller, OTHER_ACCOUNT));
    const before = await rowOf(seller);
    const logs = catchLogs();
    const without = { PAYOUT_DETAILS_KEY: key };
    const res = await callWith(without, '/wallet/payout-details', {
      token: seller.token,
      method: 'PUT',
      body: BANK_ACCOUNT,
    });
    expect(await errorOf(res)).toBe('500 internal_error');
    expect(await rowOf(seller)).toEqual(before);
    expect(logs.join('\n')).toContain('PayoutKeyError');
    expect(logs.join('\n')).not.toMatch(/5399|test-only|dGVzd/);
    for (const path of ['/wallet', '/wallet/transactions', '/wallet/payout-details', '/me']) {
      expect((await callWith(without, path, seller)).status, path).toBe(200);
    }
  });
});

describe('access', () => {
  it('is for the signed-in only', async () => {
    for (const path of ['/wallet', '/wallet/transactions', '/wallet/payout-details']) {
      expect(await errorOf(await get(path)), path).toBe('401 unauthenticated');
    }
    const res = await apiJson('/wallet/payout-details', BANK_ACCOUNT, { method: 'PUT' });
    expect(await errorOf(res)).toBe('401 unauthenticated');
  });

  it('shows nobody the wallet of somebody else, not even an admin', async () => {
    await earn(prisma, seller.id, { available: 1_000, pending: 500 });
    await saved(await save(seller, BANK_ACCOUNT));
    const stranger = await signedIn(prisma);
    for (const other of [stranger, admin]) {
      expect(await walletFor(other)).toEqual(EMPTY);
      expect((await movementsOf(other)).items).toEqual([]);
      expect(await errorOf(await get('/wallet/payout-details', other.token))).toBe('404 not_found');
    }
    // Saving one's own leaves the others alone, whoever it is.
    const before = await rowOf(seller);
    await saved(await save(stranger, OTHER_ACCOUNT));
    expect(await rowOf(seller)).toEqual(before);
    const own = createIbanVault(env);
    const theirs = await rowOf(stranger);
    expect(await own.open(theirs?.ibanEncrypted ?? '', { userId: stranger.id })).toBe(OTHER_IBAN);
    await expect(own.open(theirs?.ibanEncrypted ?? '', { userId: seller.id })).rejects.toThrow();
  });
});
