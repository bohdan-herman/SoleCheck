import { ApiErrorBody, AuthSession, Conversation } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { hashPassword } from 'better-auth/crypto';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { eraseAccount } from '../server/auth/delete-account.ts';
import { withSystemContext, type Tx } from '../server/db/request-context.ts';
import type { ApiError } from '../server/security/errors.ts';
import { apiJson, registerUser, STRONG_PASSWORD, uniqueEmail, withinOneMinute } from '../test/auth.ts';
import { get, open, post, send } from '../test/chat.ts';
import { bought, buy, runOut } from '../test/checkout.ts';
import { testPrisma } from '../test/db.ts';
import {
  addAllPhotos,
  createActiveListing,
  createDraft,
  createInReview,
  createProduct,
} from '../test/fixtures.ts';
import { Browser, mockGoogle, pkcePair, runGoogleFlow, type GoogleProfile } from '../test/google.ts';
import { decide, paidPurchase } from '../test/orders.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { connect, eventually } from '../test/sockets.ts';
import { mockStripe } from '../test/stripe.ts';
import { askForPayout, BANK_ACCOUNT, catchLogs, earn } from '../test/wallet.ts';

/** plan.md M7.3: DELETE /me, all or nothing, whatever else is happening at the moment. */
const prisma = testPrisma(4);
afterAll(() => prisma.$disconnect());
afterEach(() => {
  vi.restoreAllMocks();
});

const system = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);
const remove = ({ token }: { token: string }, body: unknown = { password: STRONG_PASSWORD }) =>
  apiJson('/me', body, { token, method: 'DELETE' });

async function refusal(res: Response, status: number): Promise<string> {
  expect(res.status).toBe(status);
  const body: unknown = await res.json();
  expect(validateAgainst(responseSchemaPointer('delete', '/me', status), body)).toEqual([]);
  return ApiErrorBody.parse(body).error.code;
}

const userOf = (id: string) =>
  system((tx) =>
    tx.user.findUniqueOrThrow({
      where: { id },
      include: { sessions: true, accounts: true, pushTokens: true, payoutDetails: true },
    }),
  );
const listingOf = (id: string) => system((tx) => tx.listing.findUnique({ where: { id } }));

async function expectUntouched(id: string): Promise<void> {
  const user = await userOf(id);
  expect(user.deletedAt).toBeNull();
  expect(user.sessions.length).toBeGreaterThan(0);
  expect(user.accounts.length).toBeGreaterThan(0);
}

const googleProfile = (): GoogleProfile => ({
  sub: `google-${crypto.randomUUID()}`,
  email: uniqueEmail(),
  email_verified: true,
  name: 'Petr Googlový',
});

async function signInWithGoogle(profile: GoogleProfile): Promise<Person> {
  mockGoogle(profile);
  const { verifier, challenge } = await pkcePair();
  const target = await runGoogleFlow(new Browser(), { challenge });
  const code = target.searchParams.get('code') ?? '';
  const res = await apiJson('/auth/exchange', { code, codeVerifier: verifier });
  const { token, user } = AuthSession.parse(await res.json());
  return { token, id: user.id };
}

/** As if every session of the person had been opened that long ago. */
const signedInMinutesAgo = (userId: string, minutes: number) =>
  system((tx) =>
    tx.authSession.updateMany({
      where: { userId },
      data: { createdAt: new Date(Date.now() - minutes * 60_000) },
    }),
  );

describe('what is erased', () => {
  it('leaves nothing personal in the account and ends every session', async () => {
    const { token, session, email } = await registerUser();
    const { id } = session.user;
    const other = AuthSession.parse(
      await (await apiJson('/auth/login', { email, password: STRONG_PASSWORD })).json(),
    );
    await apiJson('/me', { phone: '+420777123456' }, { token, method: 'PATCH' });
    await apiJson('/me/push-tokens', { token: `ExponentPushToken[${id}]`, platform: 'android' }, { token });
    await apiJson('/wallet/payout-details', BANK_ACCOUNT, { token, method: 'PUT' });
    const before = await userOf(id);
    expect([before.pushTokens.length, before.payoutDetails?.ibanLast4]).toEqual([1, '5399']);
    expect(before.sessions).toHaveLength(2);
    const device = await connect(token);

    expect((await remove({ token })).status).toBe(204);

    expect(await userOf(id)).toMatchObject({
      email: `deleted+${id}@invalid`,
      emailVerified: false,
      name: 'Smazaný uživatel',
      phone: null,
      imageUrl: null,
      sessions: [],
      accounts: [],
      pushTokens: [],
      payoutDetails: null,
    });
    expect((await userOf(id)).deletedAt).not.toBeNull();
    // The code sent after the registration has the address in its key.
    expect(
      await system((tx) => tx.authVerification.count({ where: { identifier: { contains: email } } })),
    ).toBe(0);
    await eventually(() => {
      expect(device.close?.code).toBe(4401);
    });
    for (const gone of [token, other.token]) expect((await get('/me', gone)).status).toBe(401);
    expect((await apiJson('/auth/login', { email, password: STRONG_PASSWORD })).status).toBe(401);
    // An answer that got lost: the app asks again and learns that the session is over.
    expect(await refusal(await remove({ token }), 401)).toBe('unauthenticated');
  });

  it('is written to the audit log without personal data', async () => {
    const { token, session } = await registerUser();
    const { id } = session.user;
    expect((await remove({ token })).status).toBe(204);
    const entries = await system((tx) => tx.auditLog.findMany({ where: { targetId: id } }));
    expect(entries).toMatchObject([{ actorId: id, action: 'user.delete', targetType: 'user', data: null }]);
  });

  it('withdraws what was on sale or being checked and deletes drafts with their photos', async () => {
    const seller = await signedIn(prisma);
    const buyer = await signedIn(prisma);
    const { listing: active } = await createActiveListing(prisma, seller.id);
    const { listing: checking, check } = await createInReview(prisma, seller.id);
    const draft = await createDraft(prisma, seller.id);
    await addAllPhotos(prisma, draft.id);
    const key = `listings/${draft.id}/${crypto.randomUUID()}.jpg`;
    await env.MEDIA.put(key, 'photo');
    // Somebody has written about this pair, so its row has to stay for the conversation.
    const { listing: discussed } = await createActiveListing(prisma, seller.id);
    const chat = await open(discussed.id, buyer.token);
    await send(chat.id, buyer.token, { body: 'Je ještě k mání?' });
    expect((await apiJson(`/listings/${discussed.id}/reopen`, {}, { token: seller.token })).status).toBe(200);
    // Opened, but nobody has ever written there.
    const { listing: silent } = await createActiveListing(prisma, seller.id);
    await open(silent.id, buyer.token);
    expect((await apiJson(`/listings/${silent.id}/reopen`, {}, { token: seller.token })).status).toBe(200);
    const buyersPhone = await connect(buyer.token);

    expect((await remove(seller)).status).toBe(204);

    for (const { id } of [active, checking, discussed]) {
      expect(await listingOf(id)).toMatchObject({ status: 'withdrawn', reservedPaymentId: null });
    }
    expect([await listingOf(draft.id), await listingOf(silent.id)]).toEqual([null, null]);
    expect((await system((tx) => tx.aiCheck.findUniqueOrThrow({ where: { id: check.id } }))).status).toBe(
      'failed',
    );
    expect((await get(`/listings/${active.id}`)).status).toBe(404);
    await eventually(async () => {
      expect(await env.MEDIA.head(key)).toBeNull();
      expect(buyersPhone.got('conversation.updated')).toContainEqual({
        conversationId: chat.id,
        listingStatus: 'withdrawn',
      });
    });
    const seen = Conversation.parse(await (await get(`/conversations/${chat.id}`, buyer.token)).json());
    expect(seen.seller.name).toBe('Smazaný uživatel');
    expect((await get(`/conversations/${chat.id}/messages`, buyer.token)).status).toBe(200);
  });

  it('stays deleted when R2 and the sockets fail', async () => {
    const seller = await signedIn(prisma);
    const draft = await createDraft(prisma, seller.id);
    const logs = catchLogs();
    vi.spyOn(env.MEDIA, 'list').mockRejectedValue(new Error('R2 is down'));
    vi.spyOn(env.USER_HUB, 'get').mockImplementation(() => {
      throw new Error('no hub');
    });
    expect((await remove(seller)).status).toBe(204);
    vi.restoreAllMocks();
    expect((await userOf(seller.id)).deletedAt).not.toBeNull();
    expect(await listingOf(draft.id)).toBeNull();
    expect(logs.join('\n')).toContain('media_delete_failed');
  });
});

describe('who may delete', () => {
  it('needs a session, a known body and the right password', async () => {
    expect((await apiJson('/me', {}, { method: 'DELETE' })).status).toBe(401);
    const person = await signedIn(prisma);
    expect(await refusal(await remove(person, { password: 'x', userId: person.id }), 400)).toBe(
      'validation_failed',
    );
    expect(await refusal(await remove(person, { password: 'Spatne-Heslo-1234' }), 403)).toBe(
      'invalid_credentials',
    );
    expect(await refusal(await remove(person, {}), 403)).toBe('invalid_credentials');
    await expectUntouched(person.id);
  });

  it('lets a stolen session guess the password only a few times, here and in the change of it', async () => {
    await withinOneMinute();
    const person = await signedIn(prisma);
    for (let i = 0; i < 3; i += 1)
      expect((await remove(person, { password: `spatne-${i}` })).status).toBe(403);
    const change = { currentPassword: 'spatne', newPassword: 'Nove-Tenisky-Na-Kolotoci-8' };
    for (let i = 0; i < 2; i += 1) {
      expect((await apiJson('/auth/password/change', change, { token: person.token })).status).toBe(422);
    }
    const res = await remove(person);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(14 * 60);
    expect(await refusal(res, 429)).toBe('rate_limited');
    expect((await apiJson('/auth/password/change', change, { token: person.token })).status).toBe(429);
    await expectUntouched(person.id);
  });

  it('gives the attempts back to whoever knows the password', async () => {
    const person = await signedIn(prisma);
    const { listing } = await createActiveListing(prisma, person.id);
    const buyer = await signedIn(prisma);
    mockStripe();
    await bought(buyer.token, [listing.id]);
    for (let i = 0; i < 7; i += 1) expect(await refusal(await remove(person), 409)).toBe('open_orders');
  });

  it('takes a fresh sign-in with Google instead of a password, not an old one', async () => {
    const google = googleProfile();
    const old = await signInWithGoogle(google);
    await signedInMinutesAgo(old.id, 11);
    expect(await refusal(await remove(old, {}), 403)).toBe('reauth_required');
    // No password was ever set, so it cannot stand for the sign-in.
    expect(await refusal(await remove(old), 403)).toBe('reauth_required');
    // Somebody else's Google account does not help: its session is of another person.
    const other = await signInWithGoogle(googleProfile());
    expect(other.id).not.toBe(old.id);
    expect(await refusal(await remove(old, {}), 403)).toBe('reauth_required');
    await expectUntouched(old.id);

    const fresh = await signInWithGoogle(google);
    expect(fresh.id).toBe(old.id);
    // Only the new session is fresh.
    expect(await refusal(await remove(old, {}), 403)).toBe('reauth_required');
    expect((await remove(fresh, {})).status).toBe(204);
    expect((await get('/me', old.token)).status).toBe(401);
  });

  it('asks for the password also when Google is linked', async () => {
    const google = googleProfile();
    const person = await signInWithGoogle(google);
    const password = await hashPassword(STRONG_PASSWORD);
    await system((tx) =>
      tx.authAccount.create({
        data: { userId: person.id, providerId: 'credential', accountId: person.id, password },
      }),
    );
    expect(await refusal(await remove(person, {}), 403)).toBe('invalid_credentials');
    expect((await remove(person)).status).toBe(204);
  });
});

describe('starting again', () => {
  it('lets the same e-mail register as somebody new', async () => {
    const { email, token, session } = await registerUser();
    await createActiveListing(prisma, session.user.id);
    expect((await remove({ token })).status).toBe(204);
    const again = await registerUser(email);
    expect(again.session.user.id).not.toBe(session.user.id);
    expect(again.session.user).toMatchObject({ emailVerified: false, phone: null, role: 'customer' });
    const mine: unknown = await (await get('/me/listings', again.token)).json();
    expect(mine).toMatchObject({ items: [] });
  });

  it('lets the same Google account sign up as somebody new', async () => {
    const google = googleProfile();
    const first = await signInWithGoogle(google);
    expect((await remove(first, {})).status).toBe(204);
    const second = await signInWithGoogle(google);
    expect(second.id).not.toBe(first.id);
  });
});

describe('what has to end first', () => {
  it('an order waiting for its payment, of the buyer and of the seller', async () => {
    const [buyer, seller] = [await signedIn(prisma), await signedIn(prisma)];
    const { listing } = await createActiveListing(prisma, seller.id);
    mockStripe();
    const { payment } = await bought(buyer.token, [listing.id]);
    for (const person of [buyer, seller]) {
      expect(await refusal(await remove(person), 409)).toBe('open_orders');
      await expectUntouched(person.id);
    }
    // Nothing of the attempt has stayed.
    expect(await listingOf(listing.id)).toMatchObject({ status: 'active', reservedPaymentId: payment.id });
    // The time has run out, but the money may still come: Cron has to cancel the payment first.
    await runOut(prisma, payment.id);
    expect(await refusal(await remove(buyer), 409)).toBe('open_orders');
  });

  it('an order on its way or being refunded; a cancelled one is no obstacle', async () => {
    const [buyer, seller] = [await signedIn(prisma), await signedIn(prisma)];
    const { orderIds } = await paidPurchase(prisma, mockStripe(), buyer, [[seller, 2_500]]);
    const [id = ''] = orderIds;
    for (const person of [buyer, seller])
      expect(await refusal(await remove(person), 409)).toBe('open_orders');
    const admin = await signedIn(prisma, { role: 'admin' });
    const mark = { refundRequestedBy: admin.id, refundRelist: true, refundAttempts: 1 };
    await system((tx) => tx.order.update({ where: { id }, data: { ...mark, refundStartedAt: new Date() } }));
    expect(await refusal(await remove(buyer), 409)).toBe('open_orders');
    const body = { reason: 'Prodejce neodeslal', relistListing: true };
    expect((await decide(`/admin/orders/${id}/cancel`, admin.token, { body })).status).toBe(200);
    // Everything is settled: the money is back and the pair on sale again.
    for (const person of [buyer, seller]) expect((await remove(person)).status).toBe(204);
    const order = await system((tx) =>
      tx.order.findUniqueOrThrow({ where: { id }, include: { items: true } }),
    );
    expect(order).toMatchObject({ status: 'cancelled', recipientName: 'Jana Testovací' });
    expect((await listingOf(order.items[0]?.listingId ?? ''))?.status).toBe('withdrawn');
  });

  it.each([
    ['money that is still waiting', { pending: 500 }],
    ['money ready to be paid out', { available: 500 }],
  ])('%s', async (_name, money) => {
    const seller = await signedIn(prisma);
    await earn(prisma, seller.id, money);
    expect(await refusal(await remove(seller), 409)).toBe('wallet_not_empty');
    await expectUntouched(seller.id);
  });

  it('a payout on its way, until it is paid; then it stays as it was', async () => {
    const seller = await signedIn(prisma);
    await earn(prisma, seller.id, { available: 900 });
    const res = await askForPayout(seller, {
      amountCzk: 900,
      bankAccount: BANK_ACCOUNT,
      saveBankAccount: true,
    });
    expect(res.status).toBe(201);
    expect(await refusal(await remove(seller), 409)).toBe('wallet_not_empty');
    const admin = await signedIn(prisma, { role: 'admin' });
    const payout = () => system((tx) => tx.payoutRequest.findFirstOrThrow({ where: { userId: seller.id } }));
    const { id } = await payout();
    const decision = { action: 'mark_paid', bankReference: 'TEST-1' };
    const paid = await decide(`/admin/payouts/${id}/decision`, admin.token, { body: decision });
    expect(paid.status).toBe(200);
    const before = await payout();
    expect((await remove(seller)).status).toBe(204);
    expect(await payout()).toEqual(before);
  });
});

/** The deletion stops with the user locked, just before it looks into the wallet, until `go` is called. */
async function pausedDeletion(person: Person): Promise<{ go: () => Promise<Response> }> {
  await system((tx) =>
    tx.ledgerAccount.createMany({
      data: [{ ownerId: person.id, kind: 'seller_available' }],
      skipDuplicates: true,
    }),
  );
  const gate = Promise.withResolvers<undefined>();
  const locked = Promise.withResolvers<undefined>();
  const holder = system(async (tx) => {
    await tx.$queryRaw`select 1 from public.ledger_accounts where owner_id = ${person.id}::uuid for update`;
    locked.resolve(undefined);
    await gate.promise;
  });
  await locked.promise;
  const deletion = remove(person);
  await vi.waitFor(
    async () => {
      const free = await system(
        (tx) =>
          tx.$queryRaw<
            unknown[]
          >`select 1 from public.users where id = ${person.id}::uuid for key share skip locked`,
      );
      expect(free).toHaveLength(0);
    },
    { timeout: 3_000, interval: 20 },
  );
  return {
    go: async () => {
      gate.resolve(undefined);
      await holder;
      return deletion;
    },
  };
}

/** Long enough for a request to get to the lock it has to wait for. */
const aMoment = () => scheduler.wait(300);

describe('at the same moment as', () => {
  type Rival = (person: Person) => Promise<{ request: () => Promise<Response>; status: number }>;
  const RIVALS: Record<string, Rival> = {
    'a new listing': async ({ token }) => {
      const { id: productId } = await createProduct(prisma);
      return {
        request: () => apiJson('/listings', { productId, saleType: 'fixed' }, { token }),
        status: 401,
      };
    },
    'sending a draft to the check': async ({ token, id }) => {
      const draft = await createDraft(prisma, id);
      await addAllPhotos(prisma, draft.id);
      return { request: () => apiJson(`/listings/${draft.id}/submit`, {}, { token }), status: 404 };
    },
    'withdrawing a listing': async ({ token, id }) => {
      const { listing } = await createActiveListing(prisma, id);
      return { request: () => apiJson(`/listings/${listing.id}/withdraw`, {}, { token }), status: 409 };
    },
    'a purchase by the person': async ({ token }) => {
      const seller = await signedIn(prisma);
      const { listing } = await createActiveListing(prisma, seller.id);
      return { request: () => buy(token, [listing.id]), status: 401 };
    },
    'a purchase from the person': async ({ id }) => {
      const buyer = await signedIn(prisma);
      const { listing } = await createActiveListing(prisma, id);
      return { request: () => buy(buyer.token, [listing.id]), status: 409 };
    },
    'a request for a payout': (person) =>
      Promise.resolve({
        request: () =>
          askForPayout(person, { amountCzk: 500, bankAccount: BANK_ACCOUNT, saveBankAccount: true }),
        status: 401,
      }),
    'saving a bank account': ({ token }) =>
      Promise.resolve({
        request: () => apiJson('/wallet/payout-details', BANK_ACCOUNT, { token, method: 'PUT' }),
        status: 401,
      }),
    'a message': async ({ token }) => {
      const seller = await signedIn(prisma);
      const { listing } = await createActiveListing(prisma, seller.id);
      const { id } = await open(listing.id, token);
      return { request: () => post(id, token, { body: 'Dobrý den' }), status: 401 };
    },
    'registering a phone': ({ token, id }) =>
      Promise.resolve({
        request: () =>
          apiJson('/me/push-tokens', { token: `ExponentPushToken[${id}]`, platform: 'android' }, { token }),
        status: 401,
      }),
    'a change of the name': ({ token }) =>
      Promise.resolve({
        request: () => apiJson('/me', { name: 'Jana Nová' }, { token, method: 'PATCH' }),
        status: 401,
      }),
    'another deletion': (person) => Promise.resolve({ request: () => remove(person), status: 401 }),
    'a sign-in': async ({ id }) => {
      const { email } = await userOf(id);
      return { request: () => apiJson('/auth/login', { email, password: STRONG_PASSWORD }), status: 401 };
    },
  };

  it.each(Object.entries(RIVALS))('%s, which comes second', async (_name, rival) => {
    mockStripe();
    const person = await signedIn(prisma);
    const { request, status } = await rival(person);
    const { go } = await pausedDeletion(person);
    const second = request();
    await aMoment();
    expect((await go()).status).toBe(204);
    expect((await second).status).toBe(status);

    const left = await userOf(person.id);
    expect(left).toMatchObject({ name: 'Smazaný uživatel', sessions: [], accounts: [], pushTokens: [] });
    expect(left.payoutDetails).toBeNull();
    const counts = await system(async (tx) => ({
      onSale: await tx.listing.count({
        where: { sellerId: person.id, status: { in: ['draft', 'checking', 'active'] } },
      }),
      orders: await tx.order.count({ where: { OR: [{ buyerId: person.id }, { sellerId: person.id }] } }),
      payouts: await tx.payoutRequest.count({ where: { userId: person.id } }),
      messages: await tx.message.count({ where: { senderId: person.id } }),
    }));
    expect(counts).toEqual({ onSale: 0, orders: 0, payouts: 0, messages: 0 });
  });

  /** Somebody else's work that is not committed yet when the deletion begins. */
  async function overtaken(person: Person, work: (tx: Tx) => Promise<unknown>): Promise<Response> {
    const started = Promise.withResolvers<undefined>();
    const first = system(async (tx) => {
      await work(tx);
      started.resolve(undefined);
      await scheduler.wait(500);
    });
    await started.promise;
    const res = await remove(person);
    await first;
    return res;
  }

  it('a new listing, which comes first: it goes as well', async () => {
    const person = await signedIn(prisma);
    const { id: productId } = await createProduct(prisma);
    const res = await overtaken(person, (tx) =>
      tx.listing.create({ data: { sellerId: person.id, productId } }),
    );
    expect(res.status).toBe(204);
    expect(await system((tx) => tx.listing.count({ where: { sellerId: person.id } }))).toBe(0);
  });

  it.each(['buyer', 'seller'] as const)('an order, which comes first: the %s has to wait', async (side) => {
    const [buyer, seller] = [await signedIn(prisma), await signedIn(prisma)];
    const { listing } = await createActiveListing(prisma, seller.id);
    const res = await overtaken(side === 'buyer' ? buyer : seller, async (tx) => {
      // In the order of a checkout: the pair, then the payment and the order.
      await tx.$queryRaw`select 1 from public.listings where id = ${listing.id}::uuid for update`;
      const payment = await tx.payment.create({
        data: {
          buyerId: buyer.id,
          amountCzk: 2_600,
          status: 'requires_payment',
          expiresAt: new Date(Date.now() + 1_200_000),
          idempotencyKey: crypto.randomUUID(),
        },
      });
      await tx.order.create({
        data: {
          buyerId: buyer.id,
          sellerId: seller.id,
          paymentId: payment.id,
          itemsCzk: 2_500,
          shippingCzk: 100,
          totalCzk: 2_600,
          shippingMethod: 'zasilkovna',
          shippingAddress: 'Z-BOX Testovací 1',
          recipientName: 'Jana Testovací',
          recipientPhone: '+420777123456',
          recipientEmail: 'jana@example.test',
        },
      });
    });
    expect(await refusal(res, 409)).toBe('open_orders');
    expect((await listingOf(listing.id))?.status).toBe('active');
  });

  it('a request for a payout, which comes first', async () => {
    const seller = await signedIn(prisma);
    const res = await overtaken(seller, (tx) =>
      tx.payoutRequest.create({
        data: {
          userId: seller.id,
          amountCzk: 500,
          status: 'requested',
          ibanSnapshotEncrypted: 'v1:test:test',
          ibanLast4: '5399',
          accountHolder: 'Jana Testovací',
          idempotencyKey: crypto.randomUUID(),
        },
      }),
    );
    expect(await refusal(res, 409)).toBe('wallet_not_empty');
  });

  it('a sign-in on another phone, which comes first: that session ends too', async () => {
    const person = await signedIn(prisma);
    const res = await overtaken(person, (tx) =>
      tx.authSession.create({
        data: { userId: person.id, token: crypto.randomUUID(), expiresAt: new Date(Date.now() + 60_000) },
      }),
    );
    expect(res.status).toBe(204);
    expect((await userOf(person.id)).sessions).toEqual([]);
  });
});

describe('administrators', () => {
  it('may leave while there is another one', async () => {
    const [admin] = [await signedIn(prisma, { role: 'admin' }), await signedIn(prisma, { role: 'admin' })];
    expect((await remove(admin)).status).toBe(204);
  });

  it('the last one may not', async () => {
    const admin = await signedIn(prisma, { role: 'admin' });
    const session = await system((tx) => tx.authSession.findFirstOrThrow({ where: { userId: admin.id } }));
    // Rolled back in the end: the database is shared with other tests, which need their administrators.
    const attempt = system(async (tx) => {
      await tx.user.updateMany({
        where: { role: 'admin', id: { not: admin.id } },
        data: { role: 'customer' },
      });
      await eraseAccount(tx, {
        userId: admin.id,
        role: 'admin',
        email: '',
        emailVerified: true,
        sessionId: session.id,
        sessionExpiresAt: session.expiresAt,
        sessionToken: session.token,
      });
    });
    await expect(attempt).rejects.toMatchObject({
      status: 409,
      code: 'last_admin',
    } satisfies Partial<ApiError>);
    await expectUntouched(admin.id);
  });

  it('leave, and lose their role, one after another', async () => {
    const [leaving, demoted, admin] = await Promise.all(
      [1, 2, 3].map(() => signedIn(prisma, { role: 'admin' })),
    );
    if (!leaving || !demoted || !admin) throw new Error('three administrators expected');
    const done: string[] = [];
    let requests: Promise<unknown>[] = [];
    await system(async (tx) => {
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('admins'))`;
      requests = [
        remove(leaving).then(({ status }) => done.push(`deleted ${status}`)),
        apiJson(
          `/admin/users/${demoted.id}/role`,
          { role: 'customer' },
          { token: admin.token, method: 'PUT' },
        ).then(({ status }) => done.push(`changed ${status}`)),
      ];
      await scheduler.wait(700);
      expect(done).toEqual([]);
    });
    await Promise.all(requests);
    expect(done.sort()).toEqual(['changed 200', 'deleted 204']);
  });
});
