import { Buffer } from 'node:buffer';
import { ApiErrorBody, Payout, PayoutsPage, Wallet, WalletTransactionsPage } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withSystemContext } from '../server/db/request-context.ts';
import { createIbanVault } from '../server/wallet/crypto.ts';
import { queryString } from '../test/api.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf, get } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { catchNews } from '../test/orders.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import {
  askForPayout,
  balancesOf,
  BANK_ACCOUNT,
  callWith,
  catchLogs,
  earn,
  IBAN,
  OTHER_ACCOUNT,
  OTHER_IBAN,
  payoutLedger,
} from '../test/wallet.ts';

/** plan.md M6.4: money is asked for once, only as much as there is, and stays with the account it was asked to. */
const prisma = testPrisma(12);
const vault = createIbanVault(env);
let seller: Person;

beforeAll(async () => {
  await prisma.$connect();
});
beforeEach(async () => {
  catchNews();
  seller = await signedIn(prisma);
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

const created = async (res: Response) => Payout.parse(await bodyOf(res, 'post', '/wallet/payouts', 201));
const errorOf = async (res: Response) => `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
const save = ({ token }: Person, body: unknown) =>
  apiJson('/wallet/payout-details', body, { token, method: 'PUT' });
const payoutsOf = async ({ token }: Person, params: Record<string, string> = {}) =>
  PayoutsPage.parse(
    await bodyOf(await get(`/wallet/payouts?${queryString(params)}`, token), 'get', '/wallet/payouts'),
  );
const rowsOf = ({ id }: Person) =>
  withSystemContext(prisma, (tx) => tx.payoutRequest.findMany({ where: { userId: id } }));
/** Closes the open payout, as an admin would. */
const reject = (id: string, adminId: string) =>
  withSystemContext(prisma, (tx) =>
    tx.payoutRequest.update({
      where: { id },
      data: { status: 'rejected', rejectReason: 'Test', decidedBy: adminId, decidedAt: new Date() },
    }),
  );

describe('POST /wallet/payouts', () => {
  it('sets the money aside and keeps the account with the request', async () => {
    await earn(prisma, seller.id, { available: 2_600, pending: 500 });
    const payout = await created(await askForPayout(seller, { amountCzk: 2_000, bankAccount: BANK_ACCOUNT }));
    expect(payout).toMatchObject({
      amountCzk: 2_000,
      status: 'requested',
      ibanLast4: '5399',
      bankReference: null,
      rejectReason: null,
      decidedAt: null,
      paidAt: null,
    });
    const wallet = Wallet.parse(await bodyOf(await get('/wallet', seller.token), 'get', '/wallet'));
    // Not asked to be remembered, so it is not.
    expect(wallet).toMatchObject({
      pendingCzk: 500,
      availableCzk: 600,
      payoutReservedCzk: 2_000,
      hasPayoutDetails: false,
    });
    expect(await payoutLedger(prisma, payout.id)).toEqual([
      'payout_requested seller_available -2000',
      'payout_requested seller_payout_reserved 2000',
    ]);
    const [row] = await rowsOf(seller);
    expect(row).toMatchObject({ id: payout.id, accountHolder: 'Jana Testovací' });
    const sealed = row?.ibanSnapshotEncrypted ?? '';
    expect(await vault.open(sealed, { userId: seller.id, payoutId: payout.id })).toBe(IBAN);
    await expect(vault.open(sealed, { userId: seller.id })).rejects.toThrow();
  });

  it('shows it in the history under the end of the account', async () => {
    await earn(prisma, seller.id, { available: 1_000 });
    const payout = await created(await askForPayout(seller, { amountCzk: 400, bankAccount: BANK_ACCOUNT }));
    const res = await get('/wallet/transactions?limit=1', seller.token);
    const { items } = WalletTransactionsPage.parse(await bodyOf(res, 'get', '/wallet/transactions'));
    expect(items).toMatchObject([
      {
        kind: 'payout_requested',
        title: 'Výplata na účet …5399',
        payoutStatus: 'requested',
        account: 'available',
        amountCzk: -400,
        payoutId: payout.id,
        orderId: null,
      },
    ]);
  });

  it('takes the saved account, and a later change of it does not touch the request', async () => {
    await earn(prisma, seller.id, { available: 1_000 });
    await save(seller, BANK_ACCOUNT);
    const payout = await created(await askForPayout(seller, { amountCzk: 1_000 }));
    expect(payout.ibanLast4).toBe('5399');
    await save(seller, OTHER_ACCOUNT);
    const [row] = await rowsOf(seller);
    expect(row).toMatchObject({ ibanLast4: '5399', accountHolder: 'Jana Testovací' });
    const owner = { userId: seller.id, payoutId: payout.id };
    expect(await vault.open(row?.ibanSnapshotEncrypted ?? '', owner)).toBe(IBAN);
    expect((await payoutsOf(seller)).items).toEqual([payout]);
  });

  it('remembers the account when asked to, over the one that was there', async () => {
    await earn(prisma, seller.id, { available: 1_000 });
    await save(seller, BANK_ACCOUNT);
    await created(
      await askForPayout(seller, { amountCzk: 1_000, bankAccount: OTHER_ACCOUNT, saveBankAccount: true }),
    );
    const details = await withSystemContext(prisma, (tx) =>
      tx.payoutDetails.findUniqueOrThrow({ where: { userId: seller.id } }),
    );
    expect(details).toMatchObject({ ibanLast4: '8930', accountHolder: 'Jana Nová' });
    expect(await vault.open(details.ibanEncrypted, { userId: seller.id })).toBe(OTHER_IBAN);
  });

  it.each([
    ['less than the least', 199, '422 below_minimum'],
    ['more than there is', 1_001, '422 insufficient_funds'],
    ['more than any wallet has', 9_000_000_000, '422 insufficient_funds'],
    ['nothing', 0, '400 validation_failed'],
    ['less than nothing', -500, '400 validation_failed'],
    ['a part of a crown', 200.5, '400 validation_failed'],
    ['a text', '500', '400 validation_failed'],
  ])('refuses %s', async (_, amountCzk, error) => {
    // What is still waiting for its delivery does not count.
    await earn(prisma, seller.id, { available: 1_000, pending: 5_000 });
    const body = { amountCzk, bankAccount: BANK_ACCOUNT, saveBankAccount: true };
    expect(await errorOf(await askForPayout(seller, body))).toBe(error);
    expect(await rowsOf(seller)).toEqual([]);
    expect(await balancesOf(prisma, seller)).toMatchObject({
      seller_available: 1_000,
      seller_pending: 5_000,
    });
    // Nor is anything saved on the way.
    expect(await errorOf(await get('/wallet/payout-details', seller.token))).toBe('404 not_found');
  });

  it('refuses a person without any money, without an account and without a key', async () => {
    const body = { amountCzk: 200, bankAccount: BANK_ACCOUNT };
    expect(await errorOf(await askForPayout(seller, body))).toBe('422 insufficient_funds');
    await earn(prisma, seller.id, { available: 1_000 });
    expect(await errorOf(await askForPayout(seller, { amountCzk: 200 }))).toBe('422 payout_details_missing');
    expect(await errorOf(await askForPayout(seller, body, null))).toBe('400 validation_failed');
    const wrong = { ...body, bankAccount: { ...BANK_ACCOUNT, iban: 'CZ65 0800 0000 1920 0014 5398' } };
    expect(await errorOf(await askForPayout(seller, wrong))).toBe('422 invalid_iban');
    expect(await rowsOf(seller)).toEqual([]);
  });

  it('is only for the signed-in', async () => {
    const nobody = { id: seller.id, token: undefined } as unknown as Person;
    expect(await errorOf(await askForPayout(nobody, { amountCzk: 200 }))).toBe('401 unauthenticated');
    expect(await errorOf(await get('/wallet/payouts'))).toBe('401 unauthenticated');
  });
});

describe('at the same time', () => {
  it('ten requests for the whole wallet make one payout', async () => {
    await earn(prisma, seller.id, { available: 5_000 });
    const body = { amountCzk: 5_000, bankAccount: BANK_ACCOUNT };
    const all = await Promise.all(Array.from({ length: 10 }, () => askForPayout(seller, body)));
    expect(all.map(({ status }) => status).sort()).toEqual([201, ...Array<number>(9).fill(409)]);
    const refused = all.filter(({ status }) => status !== 201);
    expect(new Set(await Promise.all(refused.map(errorOf)))).toEqual(new Set(['409 payout_open']));
    expect(await rowsOf(seller)).toHaveLength(1);
    expect(await balancesOf(prisma, seller)).toEqual({
      seller_pending: 0,
      seller_available: 0,
      seller_payout_reserved: 5_000,
    });
  });

  it('ten for a tenth each still make one: a person has one open request', async () => {
    await earn(prisma, seller.id, { available: 5_000 });
    const body = { amountCzk: 500, bankAccount: BANK_ACCOUNT };
    const all = await Promise.all(Array.from({ length: 10 }, () => askForPayout(seller, body)));
    expect(all.filter(({ status }) => status === 201)).toHaveLength(1);
    expect(await balancesOf(prisma, seller)).toMatchObject({
      seller_available: 4_500,
      seller_payout_reserved: 500,
    });
  });

  it('the same request sent five times is one payout, and all of them hear about it', async () => {
    await earn(prisma, seller.id, { available: 5_000 });
    const key = crypto.randomUUID();
    const body = { amountCzk: 1_000, bankAccount: BANK_ACCOUNT };
    const all = await Promise.all(Array.from({ length: 5 }, () => askForPayout(seller, body, key)));
    const payouts = await Promise.all(all.map(created));
    expect(new Set(payouts.map(({ id }) => id)).size).toBe(1);
    expect(await balancesOf(prisma, seller)).toMatchObject({ seller_available: 4_000 });
  });

  it('two people do not get into each other’s way', async () => {
    const other = await signedIn(prisma);
    await Promise.all([seller, other].map(({ id }) => earn(prisma, id, { available: 700 })));
    const body = { amountCzk: 700, bankAccount: BANK_ACCOUNT };
    const [mine, theirs] = await Promise.all([askForPayout(seller, body), askForPayout(other, body)]);
    expect([mine.status, theirs.status]).toEqual([201, 201]);
  });
});

describe('a repeated request', () => {
  it('gets its payout as it is now, also a day later', async () => {
    await earn(prisma, seller.id, { available: 5_000 });
    const admin = await signedIn(prisma, { role: 'admin' });
    const key = crypto.randomUUID();
    const body = { amountCzk: 1_000, bankAccount: BANK_ACCOUNT };
    const payout = await created(await askForPayout(seller, body, key));
    await reject(payout.id, admin.id);
    const again = { id: payout.id, status: 'rejected', rejectReason: 'Test' };
    expect(await created(await askForPayout(seller, body, key))).toMatchObject(again);
    // The night job throws old keys away (§ 5.16).
    await withSystemContext(prisma, (tx) => tx.idempotencyKey.deleteMany({ where: { key } }));
    expect(await created(await askForPayout(seller, body, key))).toMatchObject(again);
    expect(await rowsOf(seller)).toHaveLength(1);
  });

  it('with anything else in it is a mistake', async () => {
    await earn(prisma, seller.id, { available: 5_000 });
    const key = crypto.randomUUID();
    const body = { amountCzk: 1_000, bankAccount: BANK_ACCOUNT };
    await created(await askForPayout(seller, body, key));
    const others = [
      { ...body, amountCzk: 1_001 },
      { ...body, bankAccount: OTHER_ACCOUNT },
      { ...body, bankAccount: { ...BANK_ACCOUNT, accountHolder: 'Petr' } },
      { ...body, saveBankAccount: true },
      { amountCzk: 1_000 },
    ];
    for (const other of others) {
      expect(await errorOf(await askForPayout(seller, other, key))).toBe('422 idempotency_mismatch');
    }
    // The same number written in another way is the same request.
    const same = { ...body, bankAccount: { ...BANK_ACCOUNT, iban: IBAN.toLowerCase() } };
    expect((await askForPayout(seller, same, key)).status).toBe(201);
  });

  it('may be another person’s with the same key', async () => {
    const other = await signedIn(prisma);
    await Promise.all([seller, other].map(({ id }) => earn(prisma, id, { available: 700 })));
    const key = crypto.randomUUID();
    const body = { amountCzk: 700, bankAccount: BANK_ACCOUNT };
    const mine = await created(await askForPayout(seller, body, key));
    const theirs = await created(await askForPayout(other, body, key));
    expect(mine.id).not.toBe(theirs.id);
  });
});

describe('the account number', () => {
  it('is nowhere in the clear, nor as a hash that could be looked up', async () => {
    const logs = catchLogs();
    await earn(prisma, seller.id, { available: 1_000 });
    const key = crypto.randomUUID();
    const body = { amountCzk: 500, bankAccount: BANK_ACCOUNT, saveBankAccount: true };
    const res = await askForPayout(seller, body, key);
    const answer = await res.text();
    const stored = await withSystemContext(prisma, async (tx) => ({
      key: await tx.idempotencyKey.findUniqueOrThrow({ where: { userId_key: { userId: seller.id, key } } }),
      payouts: await tx.payoutRequest.findMany({ where: { userId: seller.id } }),
      details: await tx.payoutDetails.findMany({ where: { userId: seller.id } }),
      ledger: (await tx.ledgerTransaction.findMany({ where: { createdBy: seller.id } })).map(
        ({ memo }) => memo,
      ),
    }));
    for (const text of [answer, logs.join('\n'), JSON.stringify(stored)]) {
      expect(text).not.toMatch(/CZ65|19200014|20001453/);
    }
    expect(stored.key.responseBody).toEqual({ payoutId: stored.payouts[0]?.id });
    // Whoever knows the rest of the request could try all account numbers against a plain hash.
    const route = 'POST /wallet/payouts';
    const plain = [IBAN, BANK_ACCOUNT.iban].flatMap((iban) => [
      { amountCzk: 500, account: { iban, accountHolder: 'Jana Testovací' }, isSaved: true },
      { amountCzk: 500, account: JSON.stringify([iban, 'Jana Testovací']), isSaved: true },
      { ...body, bankAccount: { ...BANK_ACCOUNT, iban } },
    ]);
    for (const input of plain) {
      const bytes = new TextEncoder().encode(JSON.stringify([route, input]));
      const hash = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
      expect(stored.key.requestHash).not.toBe(hash);
    }
  });

  it('without a usable key is not taken at all', async () => {
    await earn(prisma, seller.id, { available: 1_000 });
    catchLogs();
    const res = await callWith({ PAYOUT_DETAILS_KEY: undefined }, '/wallet/payouts', {
      token: seller.token,
      method: 'POST',
      key: crypto.randomUUID(),
      body: { amountCzk: 500, bankAccount: BANK_ACCOUNT },
    });
    expect(await errorOf(res)).toBe('500 internal_error');
    expect(await rowsOf(seller)).toEqual([]);
    expect(await balancesOf(prisma, seller)).toMatchObject({ seller_available: 1_000 });
  });

  it('that was put into the row of somebody else sends no money there', async () => {
    const thief = await signedIn(prisma);
    await save(thief, OTHER_ACCOUNT);
    await save(seller, BANK_ACCOUNT);
    await earn(prisma, seller.id, { available: 1_000 });
    await withSystemContext(prisma, async (tx) => {
      const { ibanEncrypted } = await tx.payoutDetails.findUniqueOrThrow({ where: { userId: thief.id } });
      await tx.payoutDetails.update({ where: { userId: seller.id }, data: { ibanEncrypted } });
    });
    const logs = catchLogs();
    expect(await errorOf(await askForPayout(seller, { amountCzk: 500 }))).toBe('500 internal_error');
    expect(logs.join('\n')).toContain('SealedIbanError');
    expect(await rowsOf(seller)).toEqual([]);
  });
});

describe('GET /wallet/payouts', () => {
  it('gives only one’s own, page after page, also to an admin', async () => {
    const admin = await signedIn(prisma, { role: 'admin' });
    await earn(prisma, seller.id, { available: 5_000 });
    const ids: string[] = [];
    for (const amountCzk of [300, 400, 500]) {
      const { id } = await created(await askForPayout(seller, { amountCzk, bankAccount: BANK_ACCOUNT }));
      await reject(id, admin.id);
      ids.unshift(id);
    }
    const first = await payoutsOf(seller, { limit: '2' });
    const second = await payoutsOf(seller, { limit: '2', cursor: first.nextCursor ?? '' });
    expect([...first.items, ...second.items].map(({ id }) => id)).toEqual(ids);
    expect(second.nextCursor).toBeNull();
    // A cursor belongs to its list.
    const other = queryString({ cursor: first.nextCursor ?? '', limit: '2' });
    expect(await errorOf(await get(`/wallet/transactions?${other}`, seller.token))).toBe(
      '400 validation_failed',
    );
    for (const person of [admin, await signedIn(prisma)]) {
      expect(await payoutsOf(person)).toEqual({ items: [], nextCursor: null });
    }
  });
});
