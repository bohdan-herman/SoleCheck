import { ApiErrorBody, AuthSession, Me } from '@solecheck/contracts';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { sha256Base64Url, signSessionToken } from '../server/auth/tokens.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { LogRedactedMailer, type MailMessage } from '../server/notify/mailer.ts';
import { apiJson, randomIp, registerUser, STRONG_PASSWORD, uniqueEmail } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { createUser } from '../test/fixtures.ts';
import { connect, eventually } from '../test/sockets.ts';
import { TEST_BINDINGS } from '../../vitest.shared.ts';

/**
 * plan.md M1.2: e-mail codes and passwords with a mock Mailer. Locally the
 * Worker uses LogRedactedMailer (EMAIL_MODE=log-redacted); the spy captures
 * what would have been sent, so the tests can read the codes no log contains.
 */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

let sent: MailMessage[] = [];
beforeEach(() => {
  sent = [];
  vi.spyOn(LogRedactedMailer.prototype, 'send').mockImplementation((message: MailMessage) => {
    sent.push(message);
    return Promise.resolve('sent');
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

function lastCode(to: string, template: MailMessage['template']): string {
  const mail = sent.filter((m) => m.to === to && m.template === template).at(-1);
  const code = mail?.text.match(/\b(\d{6})\b/)?.[1];
  if (!code) throw new Error(`no ${template} mail`);
  return code;
}

/** Another 6-digit code, certainly wrong. */
function wrong(code: string): string {
  return String((Number(code) + 1) % 1_000_000).padStart(6, '0');
}

async function errorOf(res: Response) {
  return ApiErrorBody.parse(await res.json()).error;
}

/** Just under the whole window: the oldest attempt was taken a moment ago. */
function expectWait(res: Response, seconds: number) {
  expect(res.status).toBe(429);
  const wait = Number(res.headers.get('Retry-After'));
  expect(wait).toBeGreaterThan(seconds - 60);
  expect(wait).toBeLessThanOrEqual(seconds);
}

/** Their mails of the last 15 minutes are older than that now. */
async function quarterPasses(emails: string[]) {
  const identifiers = await Promise.all(
    emails.map(async (email) => `mail-quota:${await sha256Base64Url(email)}`),
  );
  const { count } = await withSystemContext(prisma, (tx) =>
    tx.authVerification.updateMany({
      where: { identifier: { in: identifiers } },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    }),
  );
  expect(count).toBeGreaterThan(0);
}

async function signIn(email: string, password: string) {
  const res = await apiJson('/auth/login', { email, password });
  return { status: res.status, session: res.status === 200 ? AuthSession.parse(await res.json()) : null };
}

describe('e-mail verification', () => {
  it('sends a 6-digit code on registration and stores only its keyed hash', async () => {
    const { email } = await registerUser();
    const code = lastCode(email, 'email_verification');
    expect(code).toMatch(/^\d{6}$/);
    const rows = await withSystemContext(prisma, (tx) =>
      tx.authVerification.findMany({ where: { identifier: `email-verification-otp-${email}` } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.value).not.toContain(code);
    // 15 minutes (architecture.md § 10.2).
    const ttl = (rows[0]?.expiresAt.getTime() ?? 0) - Date.now();
    expect(ttl).toBeGreaterThan(14 * 60_000);
    expect(ttl).toBeLessThanOrEqual(15 * 60_000);
  });

  it('confirms the address with the code', async () => {
    const { email, token } = await registerUser();
    const res = await apiJson(
      '/auth/email/verify/confirm',
      { code: lastCode(email, 'email_verification') },
      { token },
    );
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('post', '/auth/email/verify/confirm', 200), body)).toEqual(
      [],
    );
    expect(Me.parse(body).emailVerified).toBe(true);
    // A verified address needs no more codes.
    const again = await apiJson('/auth/email/verify/request', {}, { token });
    expect(again.status).toBe(202);
    expect(sent.filter((m) => m.to === email)).toHaveLength(1);
  });

  it('answers 422 invalid_code for a wrong code and too_many_attempts after 5 wrong ones', async () => {
    const { email, token } = await registerUser();
    const code = lastCode(email, 'email_verification');
    for (let i = 0; i < 5; i += 1) {
      const res = await apiJson(
        '/auth/email/verify/confirm',
        { code: wrong(code) },
        { token, ip: randomIp() },
      );
      expect(res.status).toBe(422);
      expect((await errorOf(res)).code).toBe('invalid_code');
    }
    const locked = await apiJson('/auth/email/verify/confirm', { code }, { token });
    expect(locked.status).toBe(422);
    expect((await errorOf(locked)).code).toBe('too_many_attempts');
  });

  it('answers 422 code_expired after 15 minutes', async () => {
    const { email, token } = await registerUser();
    const code = lastCode(email, 'email_verification');
    await withSystemContext(prisma, (tx) =>
      tx.authVerification.updateMany({
        where: { identifier: `email-verification-otp-${email}` },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      }),
    );
    const res = await apiJson('/auth/email/verify/confirm', { code }, { token });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).code).toBe('code_expired');
  });

  it('sends at most 3 mails per address in 15 minutes, then 429 with Retry-After', async () => {
    const { email, token } = await registerUser(); // mail 1
    expect((await apiJson('/auth/email/verify/request', {}, { token })).status).toBe(202); // 2
    expect((await apiJson('/auth/email/verify/request', {}, { token })).status).toBe(202); // 3
    const fourth = await apiJson('/auth/email/verify/request', {}, { token });
    expect(fourth.status).toBe(429);
    expectWait(fourth, 15 * 60);
    expect((await errorOf(fourth)).code).toBe('rate_limited');
    expect(sent.filter((m) => m.to === email)).toHaveLength(3);
    // Only the newest code is valid.
    const ok = await apiJson(
      '/auth/email/verify/confirm',
      { code: lastCode(email, 'email_verification') },
      { token },
    );
    expect(ok.status).toBe(200);
  });

  it('sends at most 10 mails per address in a day, however patient the asker', async () => {
    const { email } = await registerUser(); // mail 1
    const stranger = uniqueEmail();
    await apiJson('/auth/password/forgot', { email: stranger });
    const forgot = async () => [
      await apiJson('/auth/password/forgot', { email }),
      await apiJson('/auth/password/forgot', { email: stranger }),
    ];
    for (let i = 1; i < 10; i += 1) {
      await quarterPasses([email, stranger]);
      expect((await forgot()).map(({ status }) => status)).toEqual([202, 202]);
    }
    await quarterPasses([email, stranger]);
    // The same for an address without an account.
    for (const res of await forgot()) {
      expect((await errorOf(res)).code).toBe('rate_limited');
      expectWait(res, 24 * 60 * 60);
    }
    expect(sent.filter((m) => m.to === email)).toHaveLength(10);
  });

  it('needs a session', async () => {
    expect((await apiJson('/auth/email/verify/request', {})).status).toBe(401);
    expect((await apiJson('/auth/email/verify/confirm', { code: '123456' })).status).toBe(401);
  });

  it('does not let a failed mail (Resend refusing the address, D2-1) break registration', async () => {
    vi.spyOn(LogRedactedMailer.prototype, 'send').mockResolvedValue('failed');
    const { session } = await registerUser();
    expect(session.user.emailVerified).toBe(false);
  });
});

describe('password reset', () => {
  it('answers 202 alike for a known and an unknown address and mails only the known one', async () => {
    const { email } = await registerUser();
    const stranger = uniqueEmail();
    const known = await apiJson('/auth/password/forgot', { email });
    const unknown = await apiJson('/auth/password/forgot', { email: stranger });
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(await known.text()).toBe(await unknown.text());
    expect(sent.some((m) => m.to === email && m.template === 'password_reset')).toBe(true);
    expect(sent.some((m) => m.to === stranger)).toBe(false);
  });

  it('lets the owner in although somebody has been guessing the password', async () => {
    const { email } = await registerUser();
    for (let i = 0; i < 10; i += 1) expect((await signIn(email, `Spatne-Heslo-${i}`)).status).toBe(401);
    await apiJson('/auth/password/forgot', { email });
    const newPassword = 'Zelene-Boty-Na-Strese-42';
    const code = lastCode(email, 'password_reset');
    expect((await apiJson('/auth/password/reset', { email, code, newPassword })).status).toBe(204);
    expect((await signIn(email, newPassword)).status).toBe(200);
  });

  it('sets the new password with the code and revokes every session', async () => {
    const { email, password, token } = await registerUser();
    const other = await signIn(email, password);
    await apiJson('/auth/password/forgot', { email });
    const newPassword = 'Zelene-Boty-Na-Strese-42';
    const device = await connect(token);
    const res = await apiJson('/auth/password/reset', {
      email,
      code: lastCode(email, 'password_reset'),
      newPassword,
    });
    expect(res.status).toBe(204);
    await eventually(() => {
      expect(device.close?.code).toBe(4401);
    });
    expect((await apiJson('/auth/logout', {}, { token })).status).toBe(401);
    expect((await apiJson('/auth/logout', {}, { token: other.session?.token ?? '' })).status).toBe(401);
    expect((await signIn(email, password)).status).toBe(401);
    expect((await signIn(email, newPassword)).status).toBe(200);
  });

  it('rejects a wrong code and a common new password', async () => {
    const { email } = await registerUser();
    await apiJson('/auth/password/forgot', { email });
    const code = lastCode(email, 'password_reset');
    const bad = await apiJson('/auth/password/reset', {
      email,
      code: wrong(code),
      newPassword: STRONG_PASSWORD,
    });
    expect(bad.status).toBe(422);
    expect((await errorOf(bad)).code).toBe('invalid_code');
    const weak = await apiJson('/auth/password/reset', { email, code, newPassword: 'qwertyuiop' });
    expect(weak.status).toBe(422);
    expect((await errorOf(weak)).code).toBe('weak_password');
  });

  it('answers invalid_code for an address without an account', async () => {
    const res = await apiJson('/auth/password/reset', {
      email: uniqueEmail(),
      code: '123456',
      newPassword: STRONG_PASSWORD,
    });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).code).toBe('invalid_code');
  });
  it('gives a Google-only account a password (the code proves the mailbox)', async () => {
    const google = await createUser(prisma);
    await withSystemContext(prisma, (tx) =>
      tx.authAccount.create({
        data: { userId: google.id, providerId: 'google', accountId: crypto.randomUUID() },
      }),
    );
    await apiJson('/auth/password/forgot', { email: google.email });
    const code = lastCode(google.email, 'password_reset');
    expect(
      (await apiJson('/auth/password/reset', { email: google.email, code, newPassword: STRONG_PASSWORD }))
        .status,
    ).toBe(204);
    const session = await signIn(google.email, STRONG_PASSWORD);
    expect(session.session?.user.providers).toEqual(['credential', 'google']);
  });
});

describe('POST /auth/password/change (U9a)', () => {
  it('changes the password, keeps the current session and revokes the others', async () => {
    const { email, password, token } = await registerUser();
    const other = await signIn(email, password);
    const newPassword = 'Zelene-Boty-Na-Strese-42';
    const res = await apiJson('/auth/password/change', { currentPassword: password, newPassword }, { token });
    expect(res.status).toBe(204);
    expect((await apiJson('/auth/logout', {}, { token: other.session?.token ?? '' })).status).toBe(401);
    expect((await signIn(email, newPassword)).status).toBe(200);
    expect((await signIn(email, password)).status).toBe(401);
    expect((await apiJson('/auth/logout', {}, { token })).status).toBe(204);
  });

  it('answers 422 invalid_credentials and weak_password', async () => {
    const { token } = await registerUser();
    const wrongCurrent = await apiJson(
      '/auth/password/change',
      { currentPassword: 'Spatne-Heslo-123', newPassword: 'Zelene-Boty-Na-Strese-42' },
      { token },
    );
    expect(wrongCurrent.status).toBe(422);
    expect((await errorOf(wrongCurrent)).code).toBe('invalid_credentials');
    const weak = await apiJson(
      '/auth/password/change',
      { currentPassword: STRONG_PASSWORD, newPassword: '1234567890' },
      { token },
    );
    expect((await errorOf(weak)).code).toBe('weak_password');
  });

  it('answers no_password for an account without a password', async () => {
    const user = await createUser(prisma);
    await withSystemContext(prisma, (tx) =>
      tx.authAccount.create({
        data: { userId: user.id, providerId: 'google', accountId: crypto.randomUUID() },
      }),
    );
    // A session for the Google-only user, created as the Google flow would.
    const token = await googleSessionToken(user.id);
    const res = await apiJson(
      '/auth/password/change',
      { currentPassword: 'cokoliv', newPassword: STRONG_PASSWORD },
      { token },
    );
    expect(res.status).toBe(422);
    expect((await errorOf(res)).code).toBe('no_password');
  });
});

/** Signed bearer token for a new session of `userId` (the form issueAuthSession returns). */
async function googleSessionToken(userId: string): Promise<string> {
  const raw = crypto.randomUUID().replaceAll('-', '');
  await withSystemContext(prisma, (tx) =>
    tx.authSession.create({ data: { userId, token: raw, expiresAt: new Date(Date.now() + 86_400_000) } }),
  );
  return signSessionToken(raw, TEST_BINDINGS.BETTER_AUTH_SECRET);
}

describe('logs', () => {
  it('never contain the address or the code', async () => {
    vi.restoreAllMocks();
    const lines: string[] = [];
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(' '));
      });
    }
    const { email, token } = await registerUser();
    await apiJson('/auth/email/verify/request', {}, { token });
    await apiJson('/auth/password/forgot', { email });
    expect(lines.some((l) => l.includes('mail_sent'))).toBe(true);
    for (const line of lines) {
      expect(line).not.toContain(email);
      expect(line).not.toMatch(/\b\d{6}\b/);
    }
  });
});
