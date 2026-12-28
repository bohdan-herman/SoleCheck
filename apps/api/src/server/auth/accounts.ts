import type { AuthSession, LoginInput, LogoutInput, RegisterInput } from '@solecheck/contracts';
import { withRequestContext, withSystemContext } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import type { RequestServices } from '../services.ts';
import { sendFirstVerificationCode } from './codes.ts';
import { actorOf, type AuthContext } from './context.ts';
import { libraryErrorCode } from './library-errors.ts';
import { loginFailuresOf, LOGIN_FAILURES } from './login-attempts.ts';
import { assertStrongPassword } from './password-policy.ts';
import { quotaSpent, returnQuota, takeQuota } from './quota.ts';
import { issueAuthSession } from './session.ts';

/**
 * The `/api/v1/auth/*` facade over Better Auth (architecture.md § 10.1–10.2):
 * the app talks only to these operations, which call `auth.api.*` on the
 * server and translate the library's errors into api.yaml codes.
 */

/** The client of a request as Better Auth needs it (IP for the session's ip_hash, user agent). */
export type ClientInfo = { ip: string; userAgent: string | undefined };

const MAX_USER_AGENT = 300;

function libraryHeaders(client: ClientInfo): Headers {
  const headers = new Headers({ 'cf-connecting-ip': client.ip });
  if (client.userAgent) headers.set('user-agent', client.userAgent.slice(0, MAX_USER_AGENT));
  return headers;
}

/** `POST /auth/register` → a session for the new account; the verification code goes out right away. */
export async function register(
  services: RequestServices,
  client: ClientInfo,
  input: RegisterInput,
): Promise<AuthSession> {
  assertStrongPassword(input.password);
  let token: string | null;
  try {
    ({ token } = await services.auth.api.signUpEmail({
      body: { email: input.email.toLowerCase(), password: input.password, name: input.name },
      headers: libraryHeaders(client),
    }));
  } catch (error) {
    if (libraryErrorCode(error)?.startsWith('USER_ALREADY_EXISTS')) throw new ApiError(409, 'email_taken');
    throw error;
  }
  if (!token) throw new Error('sign-up returned no session');
  await sendFirstVerificationCode(services, input.email);
  return issueAuthSession(services.prisma, services.authConfig.BETTER_AUTH_SECRET, token);
}

/** True when the address belongs to a live account that can sign in only with Google. */
async function usesGoogleOnly(services: RequestServices, email: string): Promise<boolean> {
  const user = await withSystemContext(services.prisma, (tx) =>
    tx.user.findFirst({
      where: { email: email.toLowerCase(), deletedAt: null },
      select: {
        accounts: { select: { providerId: true } },
        _count: { select: { accounts: { where: { providerId: 'credential', password: { not: null } } } } },
      },
    }),
  );
  return user !== null && user._count.accounts === 0 && user.accounts.some((a) => a.providerId === 'google');
}

/**
 * `POST /auth/login`. Unknown address and wrong password answer the same 401
 * `invalid_credentials`; an account with Google only answers `google_account`
 * (risk accepted in architecture.md § 10.2). An attempt is taken before the
 * password is looked at, so that parallel ones count as well; the right one
 * gives them all back. 429 once they are spent, also for the right one.
 */
export async function login(
  services: RequestServices,
  client: ClientInfo,
  input: LoginInput,
): Promise<AuthSession> {
  const failures = await loginFailuresOf(input.email);
  const wait = await takeQuota(services.prisma, failures, LOGIN_FAILURES);
  if (wait !== null) throw quotaSpent(wait);
  let token: string;
  try {
    ({ token } = await services.auth.api.signInEmail({
      body: { email: input.email.toLowerCase(), password: input.password },
      headers: libraryHeaders(client),
    }));
  } catch (error) {
    if (libraryErrorCode(error) !== 'INVALID_EMAIL_OR_PASSWORD') throw error;
    if (await usesGoogleOnly(services, input.email)) throw new ApiError(401, 'google_account');
    throw new ApiError(401, 'invalid_credentials');
  }
  await returnQuota(services.prisma, failures);
  return issueAuthSession(services.prisma, services.authConfig.BETTER_AUTH_SECRET, token);
}

/**
 * `POST /auth/logout`: revokes the current session and forgets this device's
 * push token. Its WebSocket closes once the session is gone, so it cannot come back.
 */
export async function logout(services: RequestServices, ctx: AuthContext, input: LogoutInput): Promise<void> {
  const { pushToken } = input;
  if (pushToken !== undefined) {
    await withRequestContext(services.prisma, actorOf(ctx), (tx) =>
      tx.pushToken.deleteMany({ where: { userId: ctx.userId, token: pushToken } }),
    );
  }
  await withSystemContext(services.prisma, (tx) =>
    tx.authSession.deleteMany({ where: { id: ctx.sessionId, userId: ctx.userId } }),
  );
  await services.delivery.hub.disconnectSession(ctx.userId, ctx.sessionId);
}
