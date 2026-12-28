import { base64UrlEncode, codeChallengeFromDigest, codeVerifierFromBytes } from '@solecheck/domain';
import { vi } from 'vitest';
import { callApi } from './api.ts';
import { randomIp } from './auth.ts';

/**
 * A fake Google for the bridge tests: the token endpoint answers with an ID
 * token for the given profile (unsigned: Better Auth decodes, not verifies,
 * an ID token it received directly from the token endpoint over TLS).
 */
export type GoogleProfile = { sub: string; email: string; email_verified: boolean; name: string };

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

function jsonPart(value: unknown): string {
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)));
}

export function mockGoogle(profile: GoogleProfile) {
  const realFetch = globalThis.fetch.bind(globalThis);
  const tokenRequests: Request[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const request = new Request(input, init);
    if (request.url !== GOOGLE_TOKEN_URL) return realFetch(input, init);
    tokenRequests.push(request);
    const now = Math.floor(Date.now() / 1000);
    const idToken = [
      jsonPart({ alg: 'RS256', kid: 'test', typ: 'JWT' }),
      jsonPart({ iss: 'https://accounts.google.com', aud: 'test', iat: now, exp: now + 3600, ...profile }),
      'c2lnbmF0dXJl',
    ].join('.');
    return Promise.resolve(
      Response.json({
        access_token: 'google-access-token',
        refresh_token: 'google-refresh-token',
        id_token: idToken,
        expires_in: 3599,
        scope: 'openid email profile',
        token_type: 'Bearer',
      }),
    );
  });
  return { spy, tokenRequests };
}

/** A PKCE pair as the app makes it. */
export async function pkcePair() {
  const verifier = codeVerifierFromBytes(crypto.getRandomValues(new Uint8Array(32)));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge: codeChallengeFromDigest(digest) };
}

/** A minimal cookie jar for the system browser's part of the flow. */
export class Browser {
  private readonly cookies = new Map<string, string>();
  /** Its own IP, so each browser has its own RL_AUTH budget. */
  readonly ip = randomIp();

  async get(url: string): Promise<Response> {
    const target = new URL(url, 'http://localhost:8787');
    const headers = new Headers({ 'cf-connecting-ip': this.ip, 'user-agent': 'Browser-test' });
    if (this.cookies.size > 0) {
      headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    }
    const res = await callApi(`${target.pathname}${target.search}`, { headers, redirect: 'manual' });
    for (const line of res.headers.getSetCookie()) {
      const [pair = '', ...attributes] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '';
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }

  has(namePart: string): boolean {
    return [...this.cookies.keys()].some((name) => name.includes(namePart));
  }
}

export function locationOf(res: Response): URL {
  const location = res.headers.get('location');
  if (!location) throw new Error(`no redirect (status ${res.status})`);
  return new URL(location, 'http://localhost:8787');
}

/**
 * The whole browser part: start → (Google) → Better Auth callback → complete.
 * Returns the final redirect into the app.
 */
export async function runGoogleFlow(
  browser: Browser,
  options: { redirectUri?: string; challenge: string; googleError?: string; reauthUserId?: string },
): Promise<URL> {
  const redirectUri = options.redirectUri ?? 'solecheck://auth';
  const start = await browser.get(
    `/api/v1/auth/google/start?${new URLSearchParams({
      redirect_uri: redirectUri,
      code_challenge: options.challenge,
      code_challenge_method: 'S256',
      ...(options.reauthUserId === undefined ? {} : { reauth_user_id: options.reauthUserId }),
    }).toString()}`,
  );
  if (start.status !== 302) throw new Error(`start answered ${start.status}`);
  const google = locationOf(start);
  const state = google.searchParams.get('state') ?? '';
  const callbackParams = options.googleError
    ? { error: options.googleError, state }
    : { code: 'google-authorization-code', state };
  const callback = await browser.get(
    `/api/auth/callback/google?${new URLSearchParams(callbackParams).toString()}`,
  );
  const complete = await browser.get(locationOf(callback).toString());
  if (complete.status !== 302) throw new Error(`complete answered ${complete.status}`);
  const location = complete.headers.get('location') ?? '';
  return new URL(location);
}
