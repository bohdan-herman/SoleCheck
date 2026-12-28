import { ApiErrorBody, AuthSession } from '@solecheck/contracts';
import { TERMS_VERSION } from '@solecheck/domain';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { LogRedactedMailer } from '../server/notify/mailer.ts';
import { apiJson, registerUser, uniqueEmail } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import {
  Browser,
  locationOf,
  mockGoogle,
  pkcePair,
  runGoogleFlow,
  type GoogleProfile,
} from '../test/google.ts';

/** plan.md M1.3: the Google bridge with PKCE against a mocked Google token endpoint. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());
afterEach(() => {
  vi.restoreAllMocks();
});

function profile(overrides: Partial<GoogleProfile> = {}): GoogleProfile {
  return {
    sub: `google-${crypto.randomUUID()}`,
    email: uniqueEmail(),
    email_verified: true,
    name: 'Petr Googlový',
    ...overrides,
  };
}

async function exchange(code: string, codeVerifier: string) {
  return apiJson('/auth/exchange', { code, codeVerifier });
}

async function signInWithGoogle(google: GoogleProfile, redirectUri?: string) {
  mockGoogle(google);
  const { verifier, challenge } = await pkcePair();
  const target = await runGoogleFlow(new Browser(), { challenge, ...(redirectUri ? { redirectUri } : {}) });
  return { target, verifier, code: target.searchParams.get('code') ?? '' };
}

describe('Google sign-in through the bridge', () => {
  it('creates the account and hands the app a session for code + verifier', async () => {
    const google = profile();
    const { tokenRequests } = mockGoogle(google);
    const { verifier, challenge } = await pkcePair();
    const browser = new Browser();
    const target = await runGoogleFlow(browser, { challenge });
    expect(`${target.protocol}//${target.host}`).toBe('solecheck://auth');
    const code = target.searchParams.get('code') ?? '';
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tokenRequests).toHaveLength(1);
    // The system browser keeps no session of ours.
    expect(browser.has('session_token')).toBe(false);

    const res = await exchange(code, verifier);
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('post', '/auth/exchange', 200), body)).toEqual([]);
    const session = AuthSession.parse(body);
    expect(session.user).toMatchObject({
      email: google.email,
      name: google.name,
      emailVerified: true,
      hasPassword: false,
      providers: ['google'],
      role: 'customer',
    });
    // The token works on the API.
    expect((await apiJson('/auth/logout', {}, { token: session.token })).status).toBe(204);
  });

  it('keeps no Google tokens and records the terms version', async () => {
    const google = profile();
    const { code, verifier } = await signInWithGoogle(google);
    const { user } = AuthSession.parse(await (await exchange(code, verifier)).json());
    const row = await withSystemContext(prisma, (tx) =>
      tx.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          termsVersion: true,
          accounts: {
            select: {
              providerId: true,
              accountId: true,
              accessToken: true,
              refreshToken: true,
              idToken: true,
            },
          },
        },
      }),
    );
    expect(row.termsVersion).toBe(TERMS_VERSION);
    expect(row.accounts).toEqual([
      { providerId: 'google', accountId: google.sub, accessToken: null, refreshToken: null, idToken: null },
    ]);
  });

  it('returns to Expo Go (exp://…/--/auth) when that address is allowed', async () => {
    const { target, code, verifier } = await signInWithGoogle(profile(), 'exp://192.168.1.10:8081/--/auth');
    expect(target.href.startsWith('exp://192.168.1.10:8081/--/auth?code=')).toBe(true);
    expect((await exchange(code, verifier)).status).toBe(200);
  });

  it('signs a returning Google user in to the same account', async () => {
    const google = profile();
    const first = await signInWithGoogle(google);
    const a = AuthSession.parse(await (await exchange(first.code, first.verifier)).json());
    const second = await signInWithGoogle(google);
    const b = AuthSession.parse(await (await exchange(second.code, second.verifier)).json());
    expect(b.user.id).toBe(a.user.id);
  });
});

describe('the one-time code', () => {
  it('works once: a second exchange is 400 invalid_code', async () => {
    const { code, verifier } = await signInWithGoogle(profile());
    expect((await exchange(code, verifier)).status).toBe(200);
    const again = await exchange(code, verifier);
    expect(again.status).toBe(400);
    expect(ApiErrorBody.parse(await again.json()).error.code).toBe('invalid_code');
  });

  it('is not exchanged without the right verifier, and the wrong one burns it and its session', async () => {
    const { code, verifier } = await signInWithGoogle(profile());
    const { verifier: otherVerifier } = await pkcePair();
    const wrong = await exchange(code, otherVerifier);
    expect(wrong.status).toBe(400);
    expect(validateAgainst(responseSchemaPointer('post', '/auth/exchange', 400), await wrong.json())).toEqual(
      [],
    );
    expect((await exchange(code, verifier)).status).toBe(400);
  });

  it('expires after 60 seconds', async () => {
    const { code, verifier } = await signInWithGoogle(profile());
    await withSystemContext(prisma, (tx) =>
      tx.authVerification.updateMany({
        where: { identifier: { startsWith: 'google-exchange:' }, expiresAt: { gt: new Date() } },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      }),
    );
    expect((await exchange(code, verifier)).status).toBe(400);
  });

  it('leaves a session of ten minutes when nobody comes for it, and of 30 days when the app does', async () => {
    const google = profile();
    const { code, verifier } = await signInWithGoogle(google);
    const daysLeft = async () => {
      const { sessions } = await withSystemContext(prisma, (tx) =>
        tx.user.findFirstOrThrow({ where: { email: google.email }, select: { sessions: true } }),
      );
      expect(sessions).toHaveLength(1);
      return ((sessions[0]?.expiresAt.getTime() ?? 0) - Date.now()) / 86_400_000;
    };
    expect(await daysLeft()).toBeGreaterThan(0);
    expect(await daysLeft()).toBeLessThan(11 / 24 / 60);
    const session = AuthSession.parse(await (await exchange(code, verifier)).json());
    expect(await daysLeft()).toBeGreaterThan(29.9);
    expect(Date.parse(session.expiresAt) - Date.now()).toBeGreaterThan(29.9 * 86_400_000);
  });

  it('is stored only as a hash', async () => {
    const { code } = await signInWithGoogle(profile());
    const leaked = await withSystemContext(prisma, (tx) =>
      tx.authVerification.count({
        where: { OR: [{ identifier: { contains: code } }, { value: { contains: code } }] },
      }),
    );
    expect(leaked).toBe(0);
  });

  it('rejects an unknown code', async () => {
    const { verifier } = await pkcePair();
    expect((await exchange('x'.repeat(43), verifier)).status).toBe(400);
  });
});

describe('redirect_uri allowlist', () => {
  it('answers 400 with a page for an address outside ALLOWED_APP_REDIRECTS', async () => {
    const { challenge } = await pkcePair();
    for (const redirectUri of [
      'https://evil.example/auth',
      'solecheck://auth/../x',
      'solecheck://auth?x=1',
    ]) {
      const res = await new Browser().get(
        `/api/v1/auth/google/start?${new URLSearchParams({
          redirect_uri: redirectUri,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        }).toString()}`,
      );
      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('text/html');
      expect(await res.text()).toContain('Přihlášení přes Google se nezdařilo');
    }
  });

  it('requires an S256 challenge', async () => {
    const res = await new Browser().get(
      '/api/v1/auth/google/start?redirect_uri=solecheck%3A%2F%2Fauth&code_challenge=short&code_challenge_method=plain',
    );
    expect(res.status).toBe(400);
  });

  it('refuses a forged state at /complete', async () => {
    const res = await new Browser().get(
      '/api/v1/auth/google/complete?state=eyJyIjoiaHR0cHM6Ly9ldmlsIn0.forged',
    );
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });
});

describe('failures come back to the app as error=oauth_failed', () => {
  it('also when Google or the library reports a code of the same name as ours', async () => {
    for (const googleError of ['email_not_verified', 'account_not_linked']) {
      mockGoogle(profile());
      const { challenge } = await pkcePair();
      const target = await runGoogleFlow(new Browser(), { challenge, googleError });
      expect(target.searchParams.get('error')).toBe('oauth_failed');
    }
  });

  it('when the user cancels at Google', async () => {
    mockGoogle(profile());
    const { challenge } = await pkcePair();
    const target = await runGoogleFlow(new Browser(), { challenge, googleError: 'access_denied' });
    expect(target.searchParams.get('error')).toBe('oauth_failed');
    expect(target.searchParams.get('code')).toBeNull();
  });
});

describe('a failure of ours in the callback (review-m8.md SEC-007)', () => {
  const callback = (state: string) => `/api/auth/callback/google?code=google-code&state=${state}`;

  /** A browser that has been to Google as this person, and what is logged from then on. */
  async function backFromGoogle(google: GoogleProfile) {
    vi.restoreAllMocks();
    mockGoogle(google);
    const lines: unknown[][] = [];
    vi.spyOn(console, 'error').mockImplementation((...line) => lines.push(line));
    const browser = new Browser();
    const { challenge } = await pkcePair();
    const start = await browser.get(
      `/api/v1/auth/google/start?${new URLSearchParams({
        redirect_uri: 'solecheck://auth',
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }).toString()}`,
    );
    return { browser, state: locationOf(start).searchParams.get('state') ?? '', lines };
  }

  /** Lines of our own logger only: the library would add the whole error, with its message and stack. */
  function ownLines(lines: unknown[][]) {
    return lines.map((line) => {
      expect(line).toHaveLength(1);
      return z.record(z.string(), z.unknown()).parse(JSON.parse(String(line[0])));
    });
  }

  it('takes the person back to the app, and logs only its class and code', { timeout: 30_000 }, async () => {
    const google = profile();
    await signInWithGoogle(google);
    const { browser, state, lines } = await backFromGoogle(google);
    // Somebody else holds the account of Google for longer than the callback waits.
    const res = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`select set_config('app.actor', 'system', true)`;
        const held = await tx.$queryRaw<unknown[]>`
          select id from auth_accounts where account_id = ${google.sub} for update`;
        expect(held).toHaveLength(1);
        return browser.get(callback(state));
      },
      { timeout: 25_000 },
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('solecheck://auth?error=oauth_failed');
    expect(browser.has('session_token')).toBe(false);
    const failed = ownLines(lines).filter(({ event }) => event === 'google_callback_failed');
    expect(failed).toHaveLength(1);
    expect(Object.keys(failed[0] ?? {}).sort()).toEqual(['errorCode', 'errorName', 'event', 'level']);
    // lock_not_available
    expect(failed[0]?.errorCode).toContain('55P03');
  });

  it('does so too when the library has only an error page of its own for it', async () => {
    // Postgres refuses a zero byte, so not even the lookup works.
    const { browser, state, lines } = await backFromGoogle(profile({ sub: 'google-\0' }));
    const res = await browser.get(callback(state));
    expect(res.headers.get('location')).toBe('solecheck://auth?error=oauth_failed');
    expect(ownLines(lines).length).toBeGreaterThan(0);

    const other = await backFromGoogle(profile());
    const lost = await other.browser.get(callback('forgotten'));
    expect(lost.headers.get('location')).toBe('solecheck://auth?error=oauth_failed');
  });
});

describe('account linking (architecture.md § 10.3)', () => {
  async function verifiedPasswordUser() {
    vi.spyOn(LogRedactedMailer.prototype, 'send').mockResolvedValue('sent');
    const user = await registerUser();
    await withSystemContext(prisma, (tx) =>
      tx.user.update({ where: { id: user.session.user.id }, data: { emailVerified: true } }),
    );
    return user;
  }

  it('links Google to the existing account when Google has verified the address', async () => {
    const user = await verifiedPasswordUser();
    const { code, verifier } = await signInWithGoogle(profile({ email: user.email }));
    const session = AuthSession.parse(await (await exchange(code, verifier)).json());
    expect(session.user.id).toBe(user.session.user.id);
    expect(session.user.providers).toEqual(['credential', 'google']);
  });

  it('does not link when Google has not verified the address', async () => {
    const user = await verifiedPasswordUser();
    const { target } = await signInWithGoogle(profile({ email: user.email, email_verified: false }));
    expect(target.searchParams.get('error')).toBe('oauth_failed');
    const accounts = await withSystemContext(prisma, (tx) =>
      tx.authAccount.count({ where: { userId: user.session.user.id, providerId: 'google' } }),
    );
    expect(accounts).toBe(0);
  });

  async function googleAccountsOf(userId: string) {
    return withSystemContext(prisma, (tx) =>
      tx.authAccount.count({ where: { userId, providerId: 'google' } }),
    );
  }

  it('names a password account that never verified the address, and does not link it (pre-registration takeover)', async () => {
    vi.spyOn(LogRedactedMailer.prototype, 'send').mockResolvedValue('sent');
    const squatter = await registerUser();
    const { target } = await signInWithGoogle(profile({ email: squatter.email }));
    expect(target.searchParams.get('error')).toBe('email_not_verified');
    expect(target.searchParams.get('code')).toBeNull();
    expect(await googleAccountsOf(squatter.session.user.id)).toBe(0);
    const me = await withSystemContext(prisma, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id: squatter.session.user.id }, select: { emailVerified: true } }),
    );
    expect(me.emailVerified).toBe(false);
  });

  it('says only oauth_failed when neither side has verified the address', async () => {
    vi.spyOn(LogRedactedMailer.prototype, 'send').mockResolvedValue('sent');
    const user = await registerUser();
    const { target } = await signInWithGoogle(profile({ email: user.email, email_verified: false }));
    expect(target.searchParams.get('error')).toBe('oauth_failed');
    expect(await googleAccountsOf(user.session.user.id)).toBe(0);
  });
});

describe('a sign-in that only confirms the user (architecture.md § 10.5)', () => {
  /** Everything a sign-in could have written about this Google account. */
  const traceOf = ({ sub, email }: GoogleProfile) =>
    withSystemContext(prisma, async (tx) => ({
      accounts: await tx.authAccount.count({ where: { accountId: sub } }),
      users: await tx.user.findMany({
        where: { email },
        select: { id: true, emailVerified: true, updatedAt: true, _count: { select: { sessions: true } } },
      }),
    }));

  async function signedUp(google: GoogleProfile): Promise<string> {
    const { code, verifier } = await signInWithGoogle(google);
    return AuthSession.parse(await (await exchange(code, verifier)).json()).user.id;
  }

  async function confirm(google: GoogleProfile, reauthUserId: string, googleError?: string) {
    vi.restoreAllMocks();
    vi.spyOn(LogRedactedMailer.prototype, 'send').mockResolvedValue('sent');
    mockGoogle(google);
    const { verifier, challenge } = await pkcePair();
    const target = await runGoogleFlow(new Browser(), {
      challenge,
      reauthUserId,
      ...(googleError === undefined ? {} : { googleError }),
    });
    return { verifier, code: target.searchParams.get('code'), error: target.searchParams.get('error') };
  }

  it('gives the user a new session', async () => {
    const google = profile();
    const id = await signedUp(google);
    const { code, verifier } = await confirm(google, id);
    const session = AuthSession.parse(await (await exchange(code ?? '', verifier)).json());
    expect(session.user.id).toBe(id);
  });

  it('makes no account of a Google account nobody has signed up with', async () => {
    const id = await signedUp(profile());
    const stranger = profile();
    expect(await confirm(stranger, id)).toMatchObject({ code: null, error: 'other_account' });
    expect(await traceOf(stranger)).toEqual({ accounts: 0, users: [] });
    // Which can still sign up in the ordinary way.
    expect(await signedUp(stranger)).not.toBe(id);
  });

  it('does not sign in to the account of somebody else', async () => {
    const id = await signedUp(profile());
    const other = profile();
    await signedUp(other);
    const before = await traceOf(other);
    expect(before.users).toHaveLength(1);
    expect(await confirm(other, id)).toMatchObject({ code: null, error: 'other_account' });
    expect(await traceOf(other)).toEqual(before);
  });

  it.each([
    ['confirmed', true],
    ['not confirmed', false],
  ])('links nothing to a password account with the same address, %s', async (_name, emailVerified) => {
    vi.spyOn(LogRedactedMailer.prototype, 'send').mockResolvedValue('sent');
    const { email, session } = await registerUser();
    const { id } = session.user;
    await withSystemContext(prisma, (tx) => tx.user.update({ where: { id }, data: { emailVerified } }));
    const google = profile({ email });
    const before = await traceOf(google);
    // Neither when it is the account to be confirmed, nor when it is another one.
    for (const reauthUserId of [id, await signedUp(profile())]) {
      expect(await confirm(google, reauthUserId)).toMatchObject({ code: null, error: 'other_account' });
    }
    expect(await traceOf(google)).toEqual(before);
    expect(before.accounts).toBe(0);
  });

  it('says that it has failed when it has, not that the account is another one', async () => {
    const google = profile();
    const id = await signedUp(google);
    expect(await confirm(google, id, 'access_denied')).toMatchObject({ code: null, error: 'oauth_failed' });
  });

  it('needs the id of a user', async () => {
    const { challenge } = await pkcePair();
    const flow = runGoogleFlow(new Browser(), { challenge, reauthUserId: 'me' });
    await expect(flow).rejects.toThrow('start answered 400');
  });
});

describe('Better Auth routes', () => {
  it('exposes only the Google callback, not sign-up or sign-in', async () => {
    for (const path of ['/api/auth/sign-up/email', '/api/auth/sign-in/email', '/api/auth/get-session']) {
      const res = await new Browser().get(path);
      expect(res.status).toBe(404);
    }
    // Mounted, but nobody comes there without a sign-in; the library's own error page is not ours to show.
    const res = await new Browser().get('/api/auth/callback/google');
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('text/html');
  });
});
