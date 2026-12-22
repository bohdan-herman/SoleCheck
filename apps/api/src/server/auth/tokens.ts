import { base64UrlEncode } from '@solecheck/domain';
import { makeSignature } from 'better-auth/crypto';

/** Small crypto helpers of the auth module, all on WebCrypto (native in workerd). */
const encoder = new TextEncoder();

export async function hmacBase64Url(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return base64UrlEncode(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))));
}

export async function sha256Base64Url(value: string): Promise<string> {
  return base64UrlEncode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

/**
 * The bearer token the app stores: `<session token>.<HMAC>`, the form the
 * bearer plugin accepts with `requireSignature` (the same signature as Better
 * Auth's session cookie). A copy of auth_sessions alone is not a usable token.
 */
export async function signSessionToken(sessionToken: string, secret: string): Promise<string> {
  return `${sessionToken}.${await makeSignature(sessionToken, secret)}`;
}

/** 256 random bits, base64url (43 characters). */
export function randomToken(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

/** Compares two strings without an early exit at the first difference. */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}
