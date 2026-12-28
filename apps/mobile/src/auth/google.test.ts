import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { WebBrowserResultType, type WebBrowserAuthSessionResult } from 'expo-web-browser';
import { authSession, bodyOf, installFetch, json, urlOf, type FetchMock } from '../test/api';
import { createPkcePair, GoogleSignInFailed, signInWithGoogle, type GoogleDeps } from './google';

// RFC 7636 Appendix B.
const RFC_RANDOM = Uint8Array.from([
  116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186, 22, 212, 37, 77, 105, 214, 191,
  240, 91, 88, 5, 88, 83, 132, 141, 121,
]);
const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

/** SHA-256 from the test runtime's WebCrypto, standing in for expo-crypto. */
async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

let fetchMock: FetchMock;
let opened: { url: string; redirectUri: string } | null;

function deps(result: WebBrowserAuthSessionResult, redirect = 'exp://192.168.1.10:8081/--/auth'): GoogleDeps {
  return {
    randomBytes: () => RFC_RANDOM,
    sha256,
    redirectUri: () => redirect,
    openAuthSession: (url, redirectUri) => {
      opened = { url, redirectUri };
      return Promise.resolve(result);
    },
    queryOf: (url) => Object.fromEntries(new URLSearchParams(url.split('?')[1] ?? '')),
  };
}

beforeEach(() => {
  fetchMock = installFetch();
  opened = null;
});
afterEach(() => {
  fetchMock.mockReset();
});

describe('PKCE (RFC 7636 Appendix B)', () => {
  it('derives the RFC verifier and challenge', async () => {
    expect(await createPkcePair({ randomBytes: () => RFC_RANDOM, sha256 })).toEqual({
      verifier: RFC_VERIFIER,
      challenge: RFC_CHALLENGE,
    });
  });
});

describe('signInWithGoogle', () => {
  it('opens the bridge in the system browser with the challenge and exchanges code + verifier', async () => {
    fetchMock.mockResolvedValue(json(200, authSession({ providers: ['google'] })));
    const session = await signInWithGoogle(
      {},
      deps({ type: 'success', url: 'exp://192.168.1.10:8081/--/auth?code=one-time-code' }),
    );
    expect(session?.user.providers).toEqual(['google']);
    const start = new URL(opened?.url ?? '');
    expect(`${start.origin}${start.pathname}`).toBe('https://api.example.test/api/v1/auth/google/start');
    expect(Object.fromEntries(start.searchParams)).toEqual({
      redirect_uri: 'exp://192.168.1.10:8081/--/auth',
      code_challenge: RFC_CHALLENGE,
      code_challenge_method: 'S256',
    });
    expect(opened?.redirectUri).toBe('exp://192.168.1.10:8081/--/auth');
    expect(urlOf(fetchMock)).toBe('https://api.example.test/api/v1/auth/exchange');
    // The verifier goes only to our API, never through the browser.
    expect(bodyOf(fetchMock)).toEqual({ code: 'one-time-code', codeVerifier: RFC_VERIFIER });
    expect(opened?.url).not.toContain(RFC_VERIFIER);
  });

  it('returns to the build scheme solecheck://auth outside Expo Go', async () => {
    fetchMock.mockResolvedValue(json(200, authSession()));
    await signInWithGoogle({}, deps({ type: 'success', url: 'solecheck://auth?code=c' }, 'solecheck://auth'));
    expect(new URL(opened?.url ?? '').searchParams.get('redirect_uri')).toBe('solecheck://auth');
  });

  it('says whom it is to confirm, when it is to confirm somebody', async () => {
    fetchMock.mockResolvedValue(json(200, authSession()));
    const reauthUserId = '0193f0a0-0000-7000-8000-000000000001';
    await signInWithGoogle({ reauthUserId }, deps({ type: 'success', url: 'solecheck://auth?code=c' }));
    expect(new URL(opened?.url ?? '').searchParams.get('reauth_user_id')).toBe(reauthUserId);
  });

  it.each([WebBrowserResultType.CANCEL, WebBrowserResultType.DISMISS])(
    'returns null without an error when the browser is closed (%s)',
    async (type) => {
      await expect(signInWithGoogle({}, deps({ type }))).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['error=email_not_verified', 'email_not_verified'],
    ['error=other_account', 'other_account'],
    ['error=oauth_failed', 'failed'],
    ['error=something_new', 'failed'],
    ['', 'failed'],
  ])('reports «?%s» from the bridge as %s', async (query, reason) => {
    const failure = signInWithGoogle({}, deps({ type: 'success', url: `solecheck://auth?${query}` }));
    await expect(failure).rejects.toBeInstanceOf(GoogleSignInFailed);
    await expect(failure).rejects.toMatchObject({ reason });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
