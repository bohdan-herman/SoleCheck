import {
  AdminPayout,
  AdminPayoutsPage,
  ApiErrorBody,
  Badges,
  Payout,
  PayoutBankDetails,
  WalletTransactionsPage,
} from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealBankDetails } from '../server/admin/payouts.ts';
import { queryFingerprint, encodeCursor } from '../server/catalog/cursor.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { createIbanVault } from '../server/wallet/crypto.ts';
import { queryString } from '../test/api.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf, get } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { catchNews, decide } from '../test/orders.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { connect, eventually } from '../test/sockets.ts';
import {
  askForPayout,
  balancesOf,
  BANK_ACCOUNT,
  callWith,
  catchLogs,
  earn,
  IBAN,
  OTHER_ACCOUNT,
  payoutLedger,
} from '../test/wallet.ts';

/** plan.md M6.5: an admin decides about a payout once, and its money goes one way. */
const prisma = testPrisma(6);
let admin: Person;
let colleague: Person;
let seller: Person;
let news: ReturnType<typeof catchNews>;

beforeAll(async () => {
  admin = await signedIn(prisma, { role: 'admin' });
  colleague = await signedIn(prisma, { role: 'admin' });
});
beforeEach(async () => {
  news = catchNews();
  seller = await signedIn(prisma);
  await earn(prisma, seller.id, { available: 2_600 });
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

const errorOf = async (res: Response) => `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
async function requested(person = seller, amountCzk = 2_000): Promise<Payout> {
  const res = await askForPayout(person, { amountCzk, bankAccount: BANK_ACCOUNT });
  return Payout.parse(await bodyOf(res, 'post', '/wallet/payouts', 201));
}
type Action = Record<string, unknown> & { action: string };
const send = (id: string, body: Action, { token }: Person = admin, key?: string) =>
  decide(`/admin/payouts/${id}/decision`, token, { body, ...(key === undefined ? {} : { key }) });
const decided = async (res: Response) =>
  AdminPayout.parse(await bodyOf(res, 'post', '/admin/payouts/{payoutId}/decision'));
const auditOf = async (targetId: string) =>
  (
    await withSystemContext(prisma, (tx) =>
      tx.auditLog.findMany({ where: { targetId }, orderBy: { createdAt: 'asc' } }),
    )
  ).map(({ action, actorId, data }) => ({ action, actorId, data }));
const reveal = (id: string, { token }: Person = admin) => get(`/admin/payouts/${id}/bank-details`, token);

/** Without the ones from the registration. */
const payoutMails = () => news.mails.filter(({ template }) => template.startsWith('payout_'));

const APPROVE = { action: 'approve' };
const PAY = { action: 'mark_paid', bankReference: '2026-000123' };
const REJECT = { action: 'reject', reason: 'Jméno majitele účtu nesouhlasí.' };

describe('a decision', () => {
  it('pays a request at once: the money is gone from the wallet', async () => {
    const { id } = await requested();
    const payout = await decided(await send(id, PAY));
    expect(payout).toMatchObject({
      id,
      status: 'paid',
      amountCzk: 2_000,
      bankReference: '2026-000123',
      ibanLast4: '5399',
      accountHolder: 'Jana Testovací',
      walletAvailableCzk: 600,
      user: { id: seller.id },
    });
    expect(payout.paidAt).toBe(payout.decidedAt);
    expect(await balancesOf(prisma, seller)).toMatchObject({
      seller_available: 600,
      seller_payout_reserved: 0,
    });
    expect(await payoutLedger(prisma, id)).toEqual([
      'payout_paid external_bank 2000',
      'payout_paid seller_payout_reserved -2000',
      'payout_requested seller_available -2000',
      'payout_requested seller_payout_reserved 2000',
    ]);
    expect(await auditOf(id)).toEqual([
      { action: 'payout.mark_paid', actorId: admin.id, data: { from: 'requested', amountCzk: 2_000 } },
    ]);
  });

  it('may approve first, which moves nothing, and pay without a reference', async () => {
    const { id } = await requested();
    expect(await decided(await send(id, APPROVE))).toMatchObject({ status: 'approved', paidAt: null });
    expect(await balancesOf(prisma, seller)).toMatchObject({ seller_payout_reserved: 2_000 });
    const paid = await decided(await send(id, { action: 'mark_paid', bankReference: '  ' }, colleague));
    expect(paid).toMatchObject({ status: 'paid', bankReference: null });
    expect((await auditOf(id)).map(({ action, actorId }) => [action, actorId])).toEqual([
      ['payout.approve', admin.id],
      ['payout.mark_paid', colleague.id],
    ]);
  });

  it.each([
    ['a new request', []],
    ['an approved one', [APPROVE]],
  ])('rejects %s and gives the money back', async (_, before) => {
    const { id } = await requested();
    for (const action of before) await decided(await send(id, action));
    expect(await decided(await send(id, REJECT))).toMatchObject({
      status: 'rejected',
      rejectReason: REJECT.reason,
      walletAvailableCzk: 2_600,
      paidAt: null,
    });
    expect(await balancesOf(prisma, seller)).toMatchObject({
      seller_available: 2_600,
      seller_payout_reserved: 0,
    });
    // Nothing a person has written gets into the audit log.
    expect(JSON.stringify(await auditOf(id))).not.toMatch(/Jméno|Jana/);
    const res = await get('/wallet/transactions?limit=1', seller.token);
    const { items } = WalletTransactionsPage.parse(await bodyOf(res, 'get', '/wallet/transactions'));
    expect(items).toMatchObject([
      { kind: 'payout_rejected', account: 'available', amountCzk: 2_000, payoutStatus: 'rejected' },
    ]);
    // The way is free for the next one.
    expect((await requested()).id).not.toBe(id);
  });

  it.each([
    ['paid', PAY],
    ['rejected', REJECT],
  ])('cannot be changed once the payout is %s', async (status, end) => {
    const { id } = await requested();
    await decided(await send(id, end));
    const ledger = await payoutLedger(prisma, id);
    for (const again of [APPROVE, PAY, REJECT]) {
      expect(await errorOf(await send(id, again, colleague))).toBe('409 invalid_state');
    }
    expect(await payoutLedger(prisma, id)).toEqual(ledger);
    expect(await auditOf(id)).toHaveLength(1);
    const res = await get(`/admin/payouts/${id}`, admin.token);
    expect(await bodyOf(res, 'get', '/admin/payouts/{payoutId}')).toMatchObject({ status });
  });

  it('cannot approve twice', async () => {
    const { id } = await requested();
    await decided(await send(id, APPROVE));
    expect(await errorOf(await send(id, APPROVE, colleague))).toBe('409 invalid_state');
  });

  it.each([
    ['no reason', { action: 'reject' }],
    ['a reason of spaces', { action: 'reject', reason: '   ' }],
    ['a reason that is too long', { action: 'reject', reason: 'a'.repeat(301) }],
    ['a reference that is too long', { action: 'mark_paid', bankReference: 'a'.repeat(101) }],
    ['a reason to pay', { action: 'mark_paid', reason: 'x' }],
    ['an unknown action', { action: 'delete' }],
  ])('refuses %s', async (_, body) => {
    const { id } = await requested();
    expect(await errorOf(await send(id, body))).toBe('400 validation_failed');
  });

  it('needs a key and a payout that exists', async () => {
    const { id } = await requested();
    const res = await decide(`/admin/payouts/${id}/decision`, admin.token, { key: null, body: PAY });
    expect(await errorOf(res)).toBe('400 validation_failed');
    expect(await errorOf(await send(crypto.randomUUID(), PAY))).toBe('404 not_found');
  });
});

describe('at the same time', () => {
  it('of paying, rejecting and approving by two admins one end wins, with one posting', async () => {
    for (let round = 0; round < 5; round += 1) {
      const person = await signedIn(prisma);
      await earn(prisma, person.id, { available: 1_000 });
      const { id } = await requested(person, 1_000);
      const all = await Promise.all([
        send(id, PAY, admin),
        send(id, REJECT, colleague),
        send(id, APPROVE, admin),
        send(id, PAY, colleague),
        send(id, REJECT, admin),
      ]);
      const statuses = all.map(({ status }) => status);
      expect(statuses.every((status) => status === 200 || status === 409)).toBe(true);
      expect([0, 1, 3, 4].filter((i) => statuses[i] === 200)).toHaveLength(1);
      const { status } = await withSystemContext(prisma, (tx) =>
        tx.payoutRequest.findUniqueOrThrow({ where: { id } }),
      );
      const isPaid = status === 'paid';
      expect(await payoutLedger(prisma, id)).toHaveLength(4);
      expect(await balancesOf(prisma, person)).toMatchObject({
        seller_available: isPaid ? 0 : 1_000,
        seller_payout_reserved: 0,
      });
      const ends = (await auditOf(id)).filter(({ action }) => action !== 'payout.approve');
      expect(ends.map(({ action }) => action)).toEqual([isPaid ? 'payout.mark_paid' : 'payout.reject']);
    }
  });

  it('the same decision sent five times is made once and tells its owner once', async () => {
    const { id } = await requested();
    const key = crypto.randomUUID();
    const all = await Promise.all(Array.from({ length: 5 }, () => send(id, PAY, admin, key)));
    for (const res of all) expect(await decided(res)).toMatchObject({ status: 'paid' });
    expect(await auditOf(id)).toHaveLength(1);
    await eventually(() => {
      expect(payoutMails()).toHaveLength(1);
    });
    expect(news.jobs).toEqual([{ kind: 'payout', payoutId: id, status: 'paid' }]);
    // The same key cannot carry another decision, nor the same one about another payout.
    expect(await errorOf(await send(id, REJECT, admin, key))).toBe('422 idempotency_mismatch');
    const other = await signedIn(prisma);
    await earn(prisma, other.id, { available: 500 });
    const { id: otherId } = await requested(other, 500);
    expect(await errorOf(await send(otherId, PAY, admin, key))).toBe('422 idempotency_mismatch');
  });

  it('a rejection and a new request leave the wallet whole', async () => {
    const { id } = await requested();
    const [rejection, request] = await Promise.all([
      send(id, REJECT),
      askForPayout(seller, { amountCzk: 2_600, bankAccount: BANK_ACCOUNT }),
    ]);
    expect(rejection.status).toBe(200);
    expect([201, 409]).toContain(request.status);
    const balances = await balancesOf(prisma, seller);
    expect(balances).toMatchObject(
      request.status === 201
        ? { seller_available: 0, seller_payout_reserved: 2_600 }
        : { seller_available: 2_600, seller_payout_reserved: 0 },
    );
  });
});

describe('the whole account number', () => {
  it('is shown to an admin only on request, each time with a record', async () => {
    const { id } = await requested();
    const res = await reveal(id);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = PayoutBankDetails.parse(await bodyOf(res, 'get', '/admin/payouts/{payoutId}/bank-details'));
    expect(body).toEqual({ iban: IBAN, accountHolder: 'Jana Testovací' });
    await reveal(id, colleague);
    expect(await auditOf(id)).toEqual([
      { action: 'iban.decrypt', actorId: admin.id, data: null },
      { action: 'iban.decrypt', actorId: colleague.id, data: null },
    ]);
  });

  it('is the one of the request, not the one saved later', async () => {
    const { id } = await requested();
    await apiJson('/wallet/payout-details', OTHER_ACCOUNT, { token: seller.token, method: 'PUT' });
    await decided(await send(id, PAY));
    expect(await (await reveal(id)).json()).toMatchObject({ iban: IBAN });
  });

  it('is not given without the record', async () => {
    const { id } = await requested();
    const logs = catchLogs();
    // Somebody who is not in the database cannot be written down; RLS and the foreign key see to it.
    const shown = withSystemContext(prisma, (tx) =>
      revealBankDetails(tx, createIbanVault(env), { adminId: crypto.randomUUID(), payoutId: id }),
    );
    await expect(shown).rejects.toThrow();
    expect(logs.join('\n')).not.toMatch(/CZ65/);
  });

  it('is not given with another key either, and nothing says what was there', async () => {
    const { id } = await requested();
    const logs = catchLogs();
    const other = { PAYOUT_DETAILS_KEY: btoa('another-test-only-key-of-32-byte') };
    for (const bindings of [other, { PAYOUT_DETAILS_KEY: undefined }]) {
      const res = await callWith(bindings, `/admin/payouts/${id}/bank-details`, admin);
      expect(await errorOf(res)).toBe('500 internal_error');
    }
    expect(logs.join('\n')).not.toMatch(/5399|v1:|another/);
    // Deciding does not need the key: the money is already on its way or back.
    const res = await callWith({ PAYOUT_DETAILS_KEY: undefined }, `/admin/payouts/${id}/decision`, {
      token: admin.token,
      method: 'POST',
      key: crypto.randomUUID(),
      body: PAY,
    });
    expect(res.status).toBe(200);
  });

  it('is in no list, detail, decision, log, mail or push', async () => {
    const logs = catchLogs();
    const { id } = await requested();
    const answers = [
      await get(`/admin/payouts/${id}`, admin.token),
      await get('/admin/payouts?status=requested&limit=50', admin.token),
      await send(id, PAY),
    ];
    const texts = await Promise.all(answers.map((res) => res.text()));
    await eventually(() => {
      expect(payoutMails()).toHaveLength(1);
    });
    texts.push(
      logs.join('\n'),
      JSON.stringify([news.jobs, payoutMails()]),
      JSON.stringify(await auditOf(id)),
    );
    for (const text of texts) expect(text).not.toMatch(/CZ65|19200014|20001453/);
    for (const text of texts.slice(3)) expect(text).not.toMatch(/5399|Jana Testovací/);
  });
});

describe('the queue', () => {
  async function page(status: string[], cursor: string | null, limit = '50') {
    const params = new URLSearchParams(status.map((one) => ['status', one]));
    params.set('limit', limit);
    if (cursor !== null) params.set('cursor', cursor);
    const res = await get(`/admin/payouts?${params.toString()}`, admin.token);
    return AdminPayoutsPage.parse(await bodyOf(res, 'get', '/admin/payouts'));
  }
  /** The ids of a list from `start` on: the database is shared, and there may be a lot before it. */
  async function idsFrom(status: string[], start: string | null): Promise<string[]> {
    const at = { key: start ?? '', id: '00000000-0000-0000-0000-000000000000' };
    let cursor = start === null ? null : encodeCursor(await queryFingerprint({ status }), at);
    const ids: string[] = [];
    do {
      const { items, nextCursor } = await page(status, cursor, '2');
      ids.push(...items.map(({ id }) => id));
      cursor = nextCursor;
    } while (cursor !== null && ids.length < 6);
    return ids;
  }

  it('gives the longest waiting first and the decided ones from the newest', async () => {
    const start = new Date().toISOString().replace('Z', '000Z');
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const person = await signedIn(prisma);
      await earn(prisma, person.id, { available: 500 });
      ids.push((await requested(person, 500)).id);
    }
    expect(await idsFrom(['requested'], start)).toEqual(ids);
    const [first = '', second = '', third = ''] = ids;
    await decided(await send(second, APPROVE));
    expect(await idsFrom(['requested'], start)).toEqual([first, third]);
    expect(await idsFrom(['approved'], start)).toEqual([second]);
    expect(await idsFrom(['requested', 'approved'], start)).toEqual(ids);
    for (const id of ids) await decided(await send(id, PAY));
    expect((await idsFrom(['paid'], null)).slice(0, 3)).toEqual([third, second, first]);
    expect(await idsFrom(['requested', 'approved'], start)).toEqual([]);
  });

  it('is counted for admins only', async () => {
    const badges = async ({ token }: Person) =>
      Badges.parse(await bodyOf(await get('/me/badges', token), 'get', '/me/badges')).adminQueues;
    const before = (await badges(admin))?.payouts ?? 0;
    const { id } = await requested();
    expect((await badges(admin))?.payouts).toBe(before + 1);
    expect(await badges(seller)).toBeNull();
    await decided(await send(id, PAY));
    expect((await badges(admin))?.payouts).toBe(before);
  });

  it('refuses a filter nobody knows', async () => {
    const res = await get(`/admin/payouts?${queryString({ status: 'lost' })}`, admin.token);
    expect(await errorOf(res)).toBe('400 validation_failed');
  });
});

describe('access', () => {
  it('is only for admins, whosever the payout is', async () => {
    const { id } = await requested();
    const stranger = await signedIn(prisma);
    for (const { token } of [seller, stranger]) {
      for (const path of ['', `/${id}`, `/${id}/bank-details`]) {
        expect(await errorOf(await get(`/admin/payouts${path}`, token)), path).toBe('403 forbidden');
      }
      expect(await errorOf(await send(id, PAY, { ...seller, token }))).toBe('403 forbidden');
    }
    expect(await errorOf(await get(`/admin/payouts/${id}/bank-details`))).toBe('401 unauthenticated');
    expect(await auditOf(id)).toEqual([]);
    for (const path of ['', '/bank-details']) {
      const missing = await get(`/admin/payouts/${crypto.randomUUID()}${path}`, admin.token);
      expect(await errorOf(missing)).toBe('404 not_found');
    }
  });
});

describe('the owner hears about it', () => {
  it('on the open app, without a push; the end also by mail', async () => {
    const phone = await connect(seller.token);
    const { email } = await withSystemContext(prisma, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id: seller.id } }),
    );
    const { id } = await requested();
    await send(id, APPROVE);
    await send(id, REJECT);
    await eventually(() => {
      expect(payoutMails()).toHaveLength(1);
    });
    expect(phone.got('payout.updated')).toEqual([
      { payoutId: id, status: 'requested' },
      { payoutId: id, status: 'approved' },
      { payoutId: id, status: 'rejected' },
    ]);
    expect(news.jobs).toEqual([]);
    expect(payoutMails()[0]).toMatchObject({
      to: email,
      template: 'payout_rejected',
      subject: 'Výplata byla zamítnuta',
    });
    // The reason is a text about a person: only in the app.
    expect(payoutMails()[0]?.text).not.toContain('Jméno');
    phone.socket.close();
  });

  it('as a push when no app is open', async () => {
    const { id } = await requested();
    await send(id, APPROVE);
    await send(id, PAY);
    await eventually(() => {
      expect(payoutMails()).toHaveLength(1);
    });
    expect(news.jobs).toEqual([{ kind: 'payout', payoutId: id, status: 'paid' }]);
    expect(payoutMails()[0]?.subject).toMatch(/^Výplata 2\s000\sKč byla odeslána$/);
  });
});
