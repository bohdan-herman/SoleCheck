import { AuthSession } from '@solecheck/contracts';
import { codeChallengeFromDigest, codeVerifierFromBytes } from '@solecheck/domain';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { requestJson } from '../api/client';
import { readApiBaseUrl } from '../api/config';

/**
 * `email_not_verified`: a password account with this address exists but its
 * e-mail was never confirmed. `other_account`: not the one to be confirmed.
 */
type GoogleFailure = 'email_not_verified' | 'other_account' | 'failed';

/**
 * Google sign-in through the server bridge with PKCE (architecture.md § 10.3).
 * The app opens the Worker's `/auth/google/start` in the system browser
 * (ASWebAuthenticationSession / Custom Tabs; Google forbids WebViews), gets
 * back `<redirect>?code=…`, and trades the code plus its verifier for a
 * session. The verifier never leaves the app, so a foreign app catching the
 * `exp://` link cannot use the code.
 */
export class GoogleSignInFailed extends Error {
  override readonly name = 'GoogleSignInFailed';
  readonly reason: GoogleFailure;
  constructor(reason: GoogleFailure = 'failed') {
    super(`Google sign-in failed: ${reason}`);
    this.reason = reason;
  }
}

export type GoogleDeps = {
  randomBytes: (count: number) => Uint8Array;
  sha256: (text: string) => Promise<Uint8Array>;
  /** `exp://<dev server>/--/auth` in Expo Go, `solecheck://auth` in the Android build. */
  redirectUri: () => string;
  openAuthSession: (url: string, redirectUri: string) => Promise<WebBrowser.WebBrowserAuthSessionResult>;
  queryOf: (url: string) => Record<string, unknown>;
};

const expoDeps: GoogleDeps = {
  randomBytes: (count) => Crypto.getRandomBytes(count),
  sha256: async (text) =>
    new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, new TextEncoder().encode(text))),
  redirectUri: () => Linking.createURL('auth'),
  openAuthSession: (url, redirectUri) => WebBrowser.openAuthSessionAsync(url, redirectUri),
  queryOf: (url) => Linking.parse(url).queryParams ?? {},
};

/** A fresh PKCE pair (RFC 7636, S256): 32 random bytes as the verifier. */
export async function createPkcePair(deps: Pick<GoogleDeps, 'randomBytes' | 'sha256'> = expoDeps) {
  const verifier = codeVerifierFromBytes(deps.randomBytes(32));
  return { verifier, challenge: codeChallengeFromDigest(await deps.sha256(verifier)) };
}

/**
 * The whole flow. Null when the user closed the browser (A0/A1 then show no
 * error, design.md § 6.1); GoogleSignInFailed for an error the bridge
 * reported; network and API errors as thrown by the client. With
 * `reauthUserId` it only confirms this user: the server signs in, links and
 * creates nobody else (architecture.md § 10.5).
 */
export async function signInWithGoogle(
  { reauthUserId }: { reauthUserId?: string } = {},
  deps: GoogleDeps = expoDeps,
): Promise<AuthSession | null> {
  const { verifier, challenge } = await createPkcePair(deps);
  const redirectUri = deps.redirectUri();
  const query = new URLSearchParams({
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...(reauthUserId === undefined ? {} : { reauth_user_id: reauthUserId }),
  });
  const result = await deps.openAuthSession(
    `${readApiBaseUrl()}/api/v1/auth/google/start?${query.toString()}`,
    redirectUri,
  );
  if (result.type !== 'success') return null;
  const { code, error } = deps.queryOf(result.url);
  if (error === 'email_not_verified' || error === 'other_account') throw new GoogleSignInFailed(error);
  if (error !== undefined || typeof code !== 'string') throw new GoogleSignInFailed();
  return requestJson('/auth/exchange', AuthSession, {
    method: 'POST',
    body: { code, codeVerifier: verifier },
  });
}
