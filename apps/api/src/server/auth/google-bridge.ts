import type { AuthSession, ExchangeInput, GoogleStartQuery } from '@solecheck/contracts';
import { CODE_CHALLENGE_PATTERN, codeChallengeFromDigest } from '@solecheck/domain';
import { parse as parseCookies, serialize as serializeCookie } from 'hono/utils/cookie';
import { z } from 'zod';
import { withSystemContext } from '../db/request-context.ts';
import { errorCodeOf } from '../security/error-code.ts';
import { ApiError } from '../security/errors.ts';
import { log } from '../security/log.ts';
import type { RequestServices } from '../services.ts';
import { BETTER_AUTH_BASE_PATH, SESSION_TTL_SECONDS } from './better-auth.ts';
import { googleConfigured, type AuthConfig } from './config.ts';
import { confirmationOf, NOT_THE_CONFIRMED_USER } from './google-confirmation.ts';
import { issueAuthSession } from './session.ts';
import { constantTimeEqual, hmacBase64Url, randomToken, sha256Base64Url } from './tokens.ts';

/**
 * Google sign-in for the app through the server (architecture.md § 10.3):
 * the app opens `/auth/google/start` in the system browser with a PKCE
 * challenge; Better Auth runs the OAuth dance with Google; `/complete` turns
 * the browser's fresh session into a one-time code for the app's deep link;
 * the app trades code + verifier for its bearer token at `/exchange`. The
 * code is useless without the verifier, which never leaves the app, so a
 * foreign app catching the `exp://` link gains nothing.
 */

/** The bridge state rides in the callback URL; 10 minutes, like Better Auth's own OAuth state. */
const STATE_TTL_SECONDS = 600;
/** One-time code lifetime (plan.md M1.3). */
export const EXCHANGE_CODE_TTL_MS = 60_000;
/** Clock skew allowed between the state's issue time and the session's creation. */
const SESSION_SKEW_MS = 5_000;

export const GOOGLE_COMPLETE_PATH = '/api/v1/auth/google/complete';

/**
 * The bridge state once more, in the browser: whatever fails in the callback,
 * even the database with Better Auth's own state, the way back is known.
 */
const RETURN_COOKIE = 'solecheck.google_return';

const BridgeState = z.object({
  r: z.string(),
  c: z.string().regex(CODE_CHALLENGE_PATTERN),
  e: z.number().int(),
  /** The user this sign-in is to confirm; without it an ordinary one. */
  u: z.uuid().optional(),
});
type BridgeState = z.infer<typeof BridgeState>;

const ExchangeRecord = z.object({
  token: z.string().min(1),
  challenge: z.string().regex(CODE_CHALLENGE_PATTERN),
});

/** The code is stored only as a hash: a read of auth_verifications does not yield usable codes. */
async function exchangeIdentifier(code: string): Promise<string> {
  return `google-exchange:${await sha256Base64Url(code)}`;
}

export class InvalidRedirectUri extends ApiError {
  constructor() {
    super(400, 'invalid_redirect_uri');
  }
}

export class InvalidBridgeState extends ApiError {
  constructor() {
    super(400, 'validation_failed');
  }
}

/** Exact match against ALLOWED_APP_REDIRECTS; no prefixes or patterns. */
export function isAllowedRedirect(allowed: readonly string[], redirectUri: string): boolean {
  return allowed.includes(redirectUri);
}

export function withQuery(uri: string, params: Record<string, string>): string {
  return `${uri}${uri.includes('?') ? '&' : '?'}${new URLSearchParams(params).toString()}`;
}

function base64UrlJson(value: unknown): string {
  return btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64UrlJson(value: string): unknown {
  try {
    return JSON.parse(atob(value.replaceAll('-', '+').replaceAll('_', '/')));
  } catch {
    return null;
  }
}

async function signState(secret: string, state: BridgeState): Promise<string> {
  const payload = base64UrlJson(state);
  return `${payload}.${await hmacBase64Url(secret, `google-bridge:${payload}`)}`;
}

/** The verified, unexpired bridge state, or null. */
export async function readState(
  secret: string,
  value: string,
  now = Date.now(),
): Promise<BridgeState | null> {
  const [payload, signature, ...rest] = value.split('.');
  if (!payload || !signature || rest.length > 0) return null;
  if (!constantTimeEqual(signature, await hmacBase64Url(secret, `google-bridge:${payload}`))) return null;
  const state = BridgeState.safeParse(fromBase64UrlJson(payload));
  if (!state.success || state.data.e * 1000 < now) return null;
  return state.data;
}

/** The same, when it leads to an app of ours; otherwise there is nowhere to go but a page. */
async function returnState(config: AuthConfig, value: string | undefined): Promise<BridgeState> {
  const state = await readState(config.BETTER_AUTH_SECRET, value ?? '');
  if (!state || !isAllowedRedirect(config.ALLOWED_APP_REDIRECTS, state.r)) throw new InvalidBridgeState();
  return state;
}

export type Redirect = { location: string; setCookies: string[] };

/** `GET /auth/google/start`: 302 to Google through Better Auth, or to the app with `error=oauth_failed`. */
export async function startGoogleSignIn(
  services: RequestServices,
  query: GoogleStartQuery,
): Promise<Redirect> {
  const config = services.authConfig;
  if (!isAllowedRedirect(config.ALLOWED_APP_REDIRECTS, query.redirect_uri)) throw new InvalidRedirectUri();
  // Until the author creates the OAuth client, the app gets the same answer as any failed sign-in.
  if (!googleConfigured(config)) {
    return { location: withQuery(query.redirect_uri, { error: 'oauth_failed' }), setCookies: [] };
  }
  const state = await signState(config.BETTER_AUTH_SECRET, {
    r: query.redirect_uri,
    c: query.code_challenge,
    e: Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS,
    ...(query.reauth_user_id === undefined ? {} : { u: query.reauth_user_id }),
  });
  const completeUrl = `${config.BETTER_AUTH_URL}${GOOGLE_COMPLETE_PATH}?state=${encodeURIComponent(state)}`;
  const { headers, response } = await services.auth.api.signInSocial({
    body: {
      provider: 'google',
      callbackURL: completeUrl,
      errorCallbackURL: completeUrl,
      disableRedirect: true,
      ...(query.reauth_user_id === undefined ? {} : { additionalData: confirmationOf(query.reauth_user_id) }),
    },
    headers: new Headers(),
    returnHeaders: true,
  });
  if (!response.url) throw new Error('Better Auth returned no Google URL');
  const returnCookie = serializeCookie(RETURN_COOKIE, state, {
    path: `${BETTER_AUTH_BASE_PATH}/callback`,
    maxAge: STATE_TTL_SECONDS,
    httpOnly: true,
    sameSite: 'Lax',
    secure: config.BETTER_AUTH_URL.startsWith('https:'),
  });
  // Better Auth's state cookie binds the Google callback to this browser.
  return { location: response.url, setCookies: [...headers.getSetCookie(), returnCookie] };
}

/** Better Auth 1.7's callback code for every refused implicit link, whatever the reason. */
const LIBRARY_ACCOUNT_NOT_LINKED = 'account_not_linked';
/**
 * Our own value between the callback and `/complete`. It differs from every
 * library code (Better Auth has an `email_not_verified` with another meaning),
 * so nothing but `handleGoogleCallback` can produce it.
 */
const UNVERIFIED_LOCAL_ACCOUNT = 'local_account_unverified';

/** A confirmation (`reauth_user_id`) refused because of whose Google account it was, not of a failure. */
const OTHER_ACCOUNT: ReadonlySet<string> = new Set([
  NOT_THE_CONFIRMED_USER,
  LIBRARY_ACCOUNT_NOT_LINKED,
  UNVERIFIED_LOCAL_ACCOUNT,
]);

/** What the app is told; `email_not_verified` only makes sense to somebody who is signing in. */
function appErrorOf(error: string | undefined, state: BridgeState): string {
  if (error === undefined) return 'oauth_failed';
  if (state.u !== undefined) return OTHER_ACCOUNT.has(error) ? 'other_account' : 'oauth_failed';
  return error === UNVERIFIED_LOCAL_ACCOUNT ? 'email_not_verified' : 'oauth_failed';
}

/** A live password account with this address that has never confirmed it. */
async function hasUnverifiedPasswordAccount(services: RequestServices, email: string): Promise<boolean> {
  const count = await withSystemContext(services.prisma, (tx) =>
    tx.user.count({
      where: {
        email: email.toLowerCase(),
        emailVerified: false,
        deletedAt: null,
        accounts: { some: { providerId: 'credential' } },
      },
    }),
  );
  return count > 0;
}

/** Where the library sends the browser when it does not know where from it came; we have no such page. */
const isErrorPage = (location: string | null, baseUrl: string) =>
  location !== null && new URL(location, baseUrl).pathname === `${BETTER_AUTH_BASE_PATH}/error`;

/**
 * `GET /api/auth/callback/google`. When something of ours breaks, or the
 * library has lost the way, the person goes back to the app with
 * `oauth_failed`, and not to a page of JSON; without the cookie of this very
 * sign-in, a 400 page like at `/complete`.
 */
export async function handleGoogleCallback(services: RequestServices, request: Request): Promise<Response> {
  const config = services.authConfig;
  try {
    const response = await decideGoogleCallback(services, request);
    if (!isErrorPage(response.headers.get('location'), config.BETTER_AUTH_URL)) return response;
  } catch (error) {
    log('error', {
      event: 'google_callback_failed',
      errorName: error instanceof Error ? error.name : 'unknown',
      errorCode: errorCodeOf(error),
    });
  }
  const cookies = parseCookies(request.headers.get('cookie') ?? '', RETURN_COOKIE);
  const state = await returnState(config, cookies[RETURN_COOKIE]);
  return new Response(null, {
    status: 302,
    headers: { location: withQuery(state.r, { error: 'oauth_failed' }) },
  });
}

/**
 * Better Auth decides everything; this only names one of its refusals. The link stays refused, but when Google has
 * verified the address and the password account has not, the app can tell the
 * user what to do. An address Google did not verify learns nothing about our
 * accounts.
 */
async function decideGoogleCallback(services: RequestServices, request: Request): Promise<Response> {
  const response = await services.auth.handler(request);
  const location = response.headers.get('location');
  const identity = services.googleIdentity;
  if (!location || !identity?.emailVerified) return response;
  const target = new URL(location, services.authConfig.BETTER_AUTH_URL);
  if (target.searchParams.get('error') !== LIBRARY_ACCOUNT_NOT_LINKED) return response;
  if (!(await hasUnverifiedPasswordAccount(services, identity.email))) return response;
  target.searchParams.set('error', UNVERIFIED_LOCAL_ACCOUNT);
  const headers = new Headers(response.headers);
  headers.set('location', target.toString());
  return new Response(null, { status: response.status, headers });
}

/** Expires Better Auth's session cookie in the system browser: the app holds the session, not the browser. */
async function clearBrowserSession(services: RequestServices): Promise<string[]> {
  const { authCookies } = await services.auth.$context;
  const { name, attributes } = authCookies.sessionToken;
  const flags = [`Path=${attributes.path ?? '/'}`, 'Max-Age=0', 'HttpOnly', 'SameSite=Lax'];
  if (attributes.secure) flags.push('Secure');
  return [`${name}=; ${flags.join('; ')}`];
}

/**
 * `GET /auth/google/complete`: Better Auth has signed the user in and set a
 * session cookie. Turns that session into a one-time code (256 bits, 60 s,
 * stored as a hash with the PKCE challenge) and redirects to the app. An
 * unreadable state is a 400 page: without it the redirect target is unknown.
 */
export async function completeGoogleSignIn(
  services: RequestServices,
  params: { state: string; error: string | undefined },
  cookie: string | undefined,
): Promise<Redirect> {
  const state = await returnState(services.authConfig, params.state);
  const setCookies = await clearBrowserSession(services);
  const failed = { location: withQuery(state.r, { error: appErrorOf(params.error, state) }), setCookies };
  if (params.error !== undefined || !cookie) return failed;

  // Without the refresh, which would keep a session nobody has claimed yet for 30 days.
  const session = await services.auth.api.getSession({
    headers: new Headers({ cookie }),
    query: { disableRefresh: true },
  });
  const issuedAt = (state.e - STATE_TTL_SECONDS) * 1000;
  // Only a session created by this very flow, not an older one the browser still carried.
  if (!session || session.session.createdAt.getTime() < issuedAt - SESSION_SKEW_MS) return failed;

  const code = randomToken();
  const identifier = await exchangeIdentifier(code);
  await withSystemContext(services.prisma, (tx) =>
    tx.authVerification.create({
      data: {
        identifier,
        value: JSON.stringify({ token: session.session.token, challenge: state.c }),
        expiresAt: new Date(Date.now() + EXCHANGE_CODE_TTL_MS),
      },
    }),
  );
  return { location: withQuery(state.r, { code }), setCookies };
}

function invalidCode(): ApiError {
  return new ApiError(400, 'invalid_code');
}

/** Somebody has come for the session: from now on it lasts as long as any other. False when it has ended. */
async function claimSession(services: RequestServices, token: string): Promise<boolean> {
  const now = Date.now();
  const { count } = await withSystemContext(services.prisma, (tx) =>
    tx.authSession.updateMany({
      where: { token, expiresAt: { gt: new Date(now) } },
      data: { expiresAt: new Date(now + SESSION_TTL_SECONDS * 1000) },
    }),
  );
  return count === 1;
}

/**
 * `POST /auth/exchange`: one use only (the row is deleted before anything is
 * checked, so a second try or a wrong verifier burns the code), 60 seconds,
 * and S256(verifier) must equal the challenge from `/start`. On a wrong
 * verifier the session is revoked as well: it was meant for that app only.
 */
export async function exchangeCode(services: RequestServices, input: ExchangeInput): Promise<AuthSession> {
  const identifier = await exchangeIdentifier(input.code);
  const rows = await withSystemContext(
    services.prisma,
    (tx) => tx.$queryRaw<{ value: string; expiresAt: Date }[]>`
      delete from public.auth_verifications where identifier = ${identifier}
      returning value, expires_at as "expiresAt"`,
  );
  const [row] = rows;
  if (!row || row.expiresAt.getTime() < Date.now()) throw invalidCode();
  const record = ExchangeRecord.safeParse(JSON.parse(row.value));
  if (!record.success) throw invalidCode();

  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input.codeVerifier)),
  );
  if (!constantTimeEqual(codeChallengeFromDigest(digest), record.data.challenge)) {
    await withSystemContext(services.prisma, (tx) =>
      tx.authSession.deleteMany({ where: { token: record.data.token } }),
    );
    throw invalidCode();
  }
  if (!(await claimSession(services, record.data.token))) throw invalidCode();
  return issueAuthSession(services.prisma, services.authConfig.BETTER_AUTH_SECRET, record.data.token);
}
