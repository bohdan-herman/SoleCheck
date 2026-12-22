import { makeSignature } from 'better-auth/crypto';

/**
 * The bearer token the app stores: `<session token>.<HMAC>`, the form the
 * bearer plugin accepts with `requireSignature` (the same signature as Better
 * Auth's session cookie). A copy of auth_sessions alone is not a usable token.
 */
export async function signSessionToken(sessionToken: string, secret: string): Promise<string> {
  return `${sessionToken}.${await makeSignature(sessionToken, secret)}`;
}
