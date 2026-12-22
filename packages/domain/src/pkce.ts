/**
 * PKCE (RFC 7636, S256) pieces that need no platform crypto: the app hashes
 * with expo-crypto, the Worker with WebCrypto, both encode here
 * (architecture.md § 10.3).
 */
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url without padding (RFC 4648 § 5), as PKCE and our one-time codes use it. */
export function base64UrlEncode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const triple = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += BASE64URL[(triple >> 18) & 63] ?? '';
    out += BASE64URL[(triple >> 12) & 63] ?? '';
    if (b !== undefined) out += BASE64URL[(triple >> 6) & 63] ?? '';
    if (c !== undefined) out += BASE64URL[triple & 63] ?? '';
  }
  return out;
}

/** RFC 7636 § 4.1: 43–128 characters of [A-Z] / [a-z] / [0-9] / "-" / "." / "_" / "~". */
export const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;

/** base64url(SHA-256(verifier)) is always 43 characters. */
export const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Encodes 32 random bytes as a verifier (43 characters, RFC 7636 § 4.1 recommendation). */
export function codeVerifierFromBytes(random: Uint8Array): string {
  if (random.length !== 32) throw new RangeError('a PKCE verifier needs 32 random bytes');
  return base64UrlEncode(random);
}

/** The S256 challenge from the SHA-256 digest of the ASCII verifier. */
export function codeChallengeFromDigest(digest: Uint8Array): string {
  if (digest.length !== 32) throw new RangeError('S256 needs a SHA-256 digest');
  return base64UrlEncode(digest);
}
