import { ApiErrorBody, AuthSession } from '@solecheck/contracts';
import { TERMS_VERSION } from '@solecheck/domain';
import { afterAll, describe, expect, it } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { sha256Base64Url } from '../server/auth/tokens.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import {
  apiJson,
  randomIp,
  registerUser,
  STRONG_PASSWORD,
  uniqueEmail,
  withinOneMinute,
} from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { createUser } from '../test/fixtures.ts';

/** plan.md M1.1: e-mail + password through the /api/v1/auth facade, in workerd against Docker Postgres. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

async function errorCode(res: Response): Promise<string> {
  return ApiErrorBody.parse(await res.json()).error.code;
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe('POST /auth/register', () => {
  it('creates the account and a session by the contract', async () => {
    const email = uniqueEmail();
    const res = await apiJson('/auth/register', {
      email,
      password: STRONG_PASSWORD,
      name: '  Jana Nováková ',
      acceptTerms: true,
    });
    expect(res.status).toBe(201);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('post', '/auth/register', 201), body)).toEqual([]);
    const session = AuthSession.parse(body);
    expect(session.user).toMatchObject({
      email,
      name: 'Jana Nováková',
      emailVerified: false,
      role: 'customer',
      phone: null,
      hasPassword: true,
      providers: ['credential'],
    });
    // 30-day session (architecture.md § 10.1).
    const ttl = Date.parse(session.expiresAt) - Date.now();
    expect(ttl).toBeGreaterThan(29 * DAY_MS);
    expect(ttl).toBeLessThanOrEqual(30 * DAY_MS);
  });

  it('records the terms, hashes the password with scrypt and stores only a hash of the IP', async () => {
    const ip = randomIp();
    const email = uniqueEmail();
    const res = await apiJson(
      '/auth/register',
      { email, password: STRONG_PASSWORD, name: 'Jana', acceptTerms: true },
      { ip },
    );
    const { user } = AuthSession.parse(await res.json());
    const row = await withSystemContext(prisma, (tx) =>
      tx.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          termsAcceptedAt: true,
          termsVersion: true,
          accounts: { select: { providerId: true, password: true } },
          sessions: { select: { ipHash: true, userAgent: true } },
        },
      }),
    );
    expect(row.termsVersion).toBe(TERMS_VERSION);
    expect(Date.now() - row.termsAcceptedAt.getTime()).toBeLessThan(60_000);
    const [account] = row.accounts;
    expect(account?.providerId).toBe('credential');
    expect(account?.password).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/); // scrypt salt:key
    expect(account?.password).not.toContain(STRONG_PASSWORD);
    const [session] = row.sessions;
    expect(session?.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(session?.ipHash).not.toContain(ip);
  });

  it('requires acceptTerms: true', async () => {
    const base = { email: uniqueEmail(), password: STRONG_PASSWORD, name: 'Jana' };
    for (const body of [base, { ...base, acceptTerms: false }]) {
      const res = await apiJson('/auth/register', body);
      expect(res.status).toBe(400);
      const error = ApiErrorBody.parse(await res.json()).error;
      expect(error.code).toBe('validation_failed');
      expect(error.details?.issues?.map((i) => i.path)).toContain('acceptTerms');
    }
  });

  it('answers 409 email_taken for an address already registered, in any case', async () => {
    const { email } = await registerUser();
    const res = await apiJson('/auth/register', {
      email: email.toUpperCase(),
      password: STRONG_PASSWORD,
      name: 'Jiná Jana',
      acceptTerms: true,
    });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe('email_taken');
  });

  it('rejects a common password with 422 weak_password and a short one with 400', async () => {
    const weak = await apiJson('/auth/register', {
      email: uniqueEmail(),
      password: 'Qwertyuiop',
      name: 'Jana',
      acceptTerms: true,
    });
    expect(weak.status).toBe(422);
    expect(await errorCode(weak)).toBe('weak_password');
    const short = await apiJson('/auth/register', {
      email: uniqueEmail(),
      password: 'kratke',
      name: 'Jana',
      acceptTerms: true,
    });
    expect(short.status).toBe(400);
  });

  it('refuses a role in the body (mass assignment)', async () => {
    const email = uniqueEmail();
    const res = await apiJson('/auth/register', {
      email,
      password: STRONG_PASSWORD,
      name: 'Jana',
      acceptTerms: true,
      role: 'admin',
    });
    expect(res.status).toBe(400);
    const count = await withSystemContext(prisma, (tx) => tx.user.count({ where: { email } }));
    expect(count).toBe(0);
  });
});

describe('POST /auth/login', () => {
  it('signs in with the right password', async () => {
    const { email, password } = await registerUser();
    const res = await apiJson('/auth/login', { email: email.toUpperCase(), password });
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('post', '/auth/login', 200), body)).toEqual([]);
    expect(AuthSession.parse(body).user.email).toBe(email);
  });

  it('answers a wrong password and an unknown address the same way', async () => {
    const { email } = await registerUser();
    const wrong = await apiJson('/auth/login', { email, password: 'Spatne-Heslo-123' });
    const unknown = await apiJson('/auth/login', { email: uniqueEmail(), password: 'Spatne-Heslo-123' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    const a = ApiErrorBody.parse(await wrong.json()).error;
    const b = ApiErrorBody.parse(await unknown.json()).error;
    expect(a.code).toBe('invalid_credentials');
    expect({ ...a, requestId: '' }).toEqual({ ...b, requestId: '' });
  });

  it('answers 401 google_account for an account that has only Google', async () => {
    const user = await createUser(prisma);
    await withSystemContext(prisma, (tx) =>
      tx.authAccount.create({
        data: { userId: user.id, providerId: 'google', accountId: crypto.randomUUID() },
      }),
    );
    const res = await apiJson('/auth/login', { email: user.email, password: STRONG_PASSWORD });
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe('google_account');
  });

  it('limits sign-in attempts to 10 per minute per IP (RL_AUTH)', { timeout: 40_000 }, async () => {
    await withinOneMinute();
    const ip = randomIp();
    const body = { email: uniqueEmail(), password: 'Spatne-Heslo-123' };
    for (let i = 0; i < 10; i += 1) expect((await apiJson('/auth/login', body, { ip })).status).toBe(401);
    const limited = await apiJson('/auth/login', body, { ip });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('60');
    expect(await errorCode(limited)).toBe('rate_limited');
    // Another IP is not affected; the address of the ten has a limit of its own.
    expect((await apiJson('/auth/login', { ...body, email: uniqueEmail() })).status).toBe(401);
  });
});

describe('wrong passwords for one address (review-m8.md SEC-001)', () => {
  // From another IP each time, as `apiJson` does it: RL_AUTH does not notice.
  const guess = (email: string) => apiJson('/auth/login', { email, password: 'Spatne-Heslo-123' });
  async function guessTimes(email: string, times: number) {
    for (let i = 0; i < times; i += 1) expect((await guess(email)).status).toBe(401);
  }

  it('lock it after 10 in 15 minutes, alike with and without an account', { timeout: 40_000 }, async () => {
    const { email, password } = await registerUser();
    const google = await createUser(prisma);
    await withSystemContext(prisma, (tx) =>
      tx.authAccount.create({
        data: { userId: google.id, providerId: 'google', accountId: crypto.randomUUID() },
      }),
    );
    const refused: unknown[] = [];
    for (const address of [email, uniqueEmail(), google.email]) {
      await guessTimes(address, 10);
      const res = await guess(address.toUpperCase());
      const wait = Number(res.headers.get('Retry-After'));
      expect(wait).toBeGreaterThan(14 * 60);
      expect(wait).toBeLessThanOrEqual(15 * 60);
      const { error } = ApiErrorBody.parse(await res.json());
      refused.push({ status: res.status, ...error, requestId: '' });
    }
    expect(refused[0]).toMatchObject({ status: 429, code: 'rate_limited' });
    expect(refused.slice(1)).toEqual([refused[0], refused[0]]);
    // The right one does not tell itself from the wrong ones either.
    expect((await apiJson('/auth/login', { email, password })).status).toBe(429);
  });

  it('count when they are sent at once', async () => {
    const { email } = await registerUser();
    const statuses = await Promise.all(Array.from({ length: 14 }, async () => (await guess(email)).status));
    expect(statuses.filter((status) => status === 401)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(4);
  });

  it('are forgotten when the right one comes, and that one costs nothing', { timeout: 40_000 }, async () => {
    const { email, password } = await registerUser();
    for (let i = 0; i < 12; i += 1) {
      expect((await apiJson('/auth/login', { email, password })).status).toBe(200);
    }
    await guessTimes(email, 9);
    expect((await apiJson('/auth/login', { email, password })).status).toBe(200);
    await guessTimes(email, 9);
  });

  it('do not keep the owner out for longer than 15 minutes', async () => {
    const { email, password } = await registerUser();
    await guessTimes(email, 10);
    const identifier = `login-failure:${await sha256Base64Url(email)}`;
    await withSystemContext(prisma, (tx) =>
      tx.authVerification.updateMany({
        where: { identifier },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      }),
    );
    expect((await apiJson('/auth/login', { email, password })).status).toBe(200);
  });
});

describe('bearer token', () => {
  it('accepts only the signed token, not the raw session token from the database', async () => {
    const { token } = await registerUser();
    const raw = token.slice(0, token.indexOf('.'));
    expect((await apiJson('/auth/logout', {}, { token: raw })).status).toBe(401);
    expect((await apiJson('/auth/logout', {}, { token: `${raw}.forged` })).status).toBe(401);
    expect((await apiJson('/auth/logout', {}, { token })).status).toBe(204);
  });
});

describe('POST /auth/logout', () => {
  it('revokes the session: the next request with the token is 401', async () => {
    const { token } = await registerUser();
    expect((await apiJson('/auth/logout', undefined, { token, method: 'POST' })).status).toBe(204);
    const again = await apiJson('/auth/logout', {}, { token });
    expect(again.status).toBe(401);
    expect(await errorCode(again)).toBe('unauthenticated');
  });

  it('keeps the other sessions of the user', async () => {
    const { email, password, token } = await registerUser();
    const second = AuthSession.parse(await (await apiJson('/auth/login', { email, password })).json());
    expect((await apiJson('/auth/logout', {}, { token })).status).toBe(204);
    expect((await apiJson('/auth/logout', {}, { token: second.token })).status).toBe(204);
  });

  it("deletes the device's push token but never another user's", async () => {
    const alice = await registerUser();
    const bob = await registerUser();
    const aliceToken = `ExponentPushToken[${crypto.randomUUID()}]`;
    const bobToken = `ExponentPushToken[${crypto.randomUUID()}]`;
    await withSystemContext(prisma, (tx) =>
      tx.pushToken.createMany({
        data: [
          { userId: alice.session.user.id, token: aliceToken, platform: 'android' },
          { userId: bob.session.user.id, token: bobToken, platform: 'android' },
        ],
      }),
    );
    // Alice names Bob's token: it stays.
    expect((await apiJson('/auth/logout', { pushToken: bobToken }, { token: alice.token })).status).toBe(204);
    const left = await withSystemContext(prisma, (tx) =>
      tx.pushToken.findMany({ where: { token: { in: [aliceToken, bobToken] } }, select: { token: true } }),
    );
    expect(left.map((t) => t.token).sort()).toEqual([aliceToken, bobToken].sort());

    const { token } = AuthSession.parse(
      await (await apiJson('/auth/login', { email: alice.email, password: alice.password })).json(),
    );
    expect((await apiJson('/auth/logout', { pushToken: aliceToken }, { token })).status).toBe(204);
    const after = await withSystemContext(prisma, (tx) =>
      tx.pushToken.count({ where: { token: aliceToken } }),
    );
    expect(after).toBe(0);
  });

  it('answers 401 without a token', async () => {
    const res = await apiJson('/auth/logout', {});
    expect(res.status).toBe(401);
    expect(validateAgainst(responseSchemaPointer('post', '/auth/logout', 401), await res.json())).toEqual([]);
  });
});
