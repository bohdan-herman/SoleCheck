import { describe, expect, it } from 'vitest';
import {
  base64UrlEncode,
  CODE_CHALLENGE_PATTERN,
  CODE_VERIFIER_PATTERN,
  codeChallengeFromDigest,
  codeVerifierFromBytes,
} from './pkce.ts';

// RFC 7636 Appendix B.
const RFC_RANDOM = Uint8Array.from([
  116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186, 22, 212, 37, 77, 105, 214, 191,
  240, 91, 88, 5, 88, 83, 132, 141, 121,
]);
const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

// SHA-256 of RFC_VERIFIER (ASCII), as listed in RFC 7636 Appendix B.
const RFC_VERIFIER_DIGEST = Uint8Array.from([
  19, 211, 30, 150, 26, 26, 216, 236, 47, 22, 177, 12, 76, 152, 46, 8, 118, 168, 120, 173, 109, 241, 68, 86,
  110, 225, 137, 74, 203, 112, 249, 195,
]);

describe('PKCE S256 (RFC 7636 Appendix B)', () => {
  it('encodes the RFC random bytes to the RFC verifier', () => {
    expect(codeVerifierFromBytes(RFC_RANDOM)).toBe(RFC_VERIFIER);
  });

  it('derives the RFC challenge', () => {
    expect(codeChallengeFromDigest(RFC_VERIFIER_DIGEST)).toBe(RFC_CHALLENGE);
  });

  it('produces values that match the contract patterns', () => {
    expect(RFC_VERIFIER).toMatch(CODE_VERIFIER_PATTERN);
    expect(RFC_CHALLENGE).toMatch(CODE_CHALLENGE_PATTERN);
  });

  it('refuses input of the wrong size', () => {
    expect(() => codeVerifierFromBytes(new Uint8Array(16))).toThrow(RangeError);
    expect(() => codeChallengeFromDigest(new Uint8Array(20))).toThrow(RangeError);
  });
});

describe('base64UrlEncode', () => {
  it('encodes every padding case without "=" and with the URL alphabet (RFC 4648 § 5)', () => {
    const cases: [number[], string][] = [
      [[], ''],
      [[0xfb], '-w'],
      [[0xfb, 0xff], '-_8'],
      [[0xfb, 0xff, 0xbf], '-_-_'],
      [[1, 2, 3, 4, 5], 'AQIDBAU'],
    ];
    for (const [bytes, encoded] of cases) expect(base64UrlEncode(Uint8Array.from(bytes))).toBe(encoded);
  });
});
