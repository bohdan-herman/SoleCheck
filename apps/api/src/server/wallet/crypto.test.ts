import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createIbanVault, PayoutKeyError, SealedIbanError } from './crypto.ts';

/** An example of the IBAN Registry; the key is the one of vitest.shared.ts. */
const IBAN = 'CZ6508000000192000145399';
const OTHER_KEY = btoa('another-test-only-key-of-32-byte');
const vault = createIbanVault(env);
const withKey = (key: unknown) => createIbanVault({ ...env, PAYOUT_DETAILS_KEY: key as string });
const owner = { userId: crypto.randomUUID() };

/** Changes one character of the last part. */
function damage(sealed: string): string {
  const at = sealed.length - 10;
  return `${sealed.slice(0, at)}${sealed[at] === 'A' ? 'B' : 'A'}${sealed.slice(at + 1)}`;
}

describe('the IBAN vault', () => {
  it('opens what it has sealed, and shows nothing of it in between', async () => {
    const sealed = await vault.seal(IBAN, owner);
    expect(sealed).toMatch(/^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/=]+$/);
    expect(atob(sealed.split(':')[2] ?? '')).not.toContain('5399');
    expect(await vault.open(sealed, owner)).toBe(IBAN);
  });

  it('never writes the same number in the same way twice', async () => {
    const all = await Promise.all(Array.from({ length: 50 }, () => vault.seal(IBAN, owner)));
    expect(new Set(all.map((sealed) => sealed.split(':')[1])).size).toBe(50);
    expect(new Set(all.map((sealed) => sealed.split(':')[2])).size).toBe(50);
  });

  it('opens it only for its owner and in its place', async () => {
    const payoutId = crypto.randomUUID();
    const details = await vault.seal(IBAN, owner);
    const snapshot = await vault.seal(IBAN, { ...owner, payoutId });
    expect(await vault.open(snapshot, { ...owner, payoutId })).toBe(IBAN);
    const elsewhere = [
      [details, { userId: crypto.randomUUID() }],
      [details, { ...owner, payoutId }],
      [snapshot, owner],
      [snapshot, { ...owner, payoutId: crypto.randomUUID() }],
      [snapshot, { userId: crypto.randomUUID(), payoutId }],
    ] as const;
    for (const [sealed, somebody] of elsewhere) {
      await expect(vault.open(sealed, somebody)).rejects.toThrow(SealedIbanError);
    }
  });

  it.each([
    ['damaged', damage],
    ['with another IV', (sealed: string) => sealed.replace(/:[^:]+:/, `:${btoa('0123456789ab')}:`)],
    ['of a version nobody knows', (sealed: string) => sealed.replace('v1', 'v9')],
    ['of a version that is a word of JavaScript', (sealed: string) => sealed.replace('v1', 'constructor')],
    ['not sealed at all', () => IBAN],
    ['empty', () => ''],
  ])('refuses a row that is %s, without repeating it', async (_, change) => {
    const sealed = change(await vault.seal(IBAN, owner));
    const error: unknown = await vault.open(sealed, owner).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(SealedIbanError);
    expect(String(error)).not.toMatch(/CZ65|5399|v1:/);
  });

  it('cannot read what another key has written', async () => {
    const sealed = await vault.seal(IBAN, owner);
    await expect(withKey(OTHER_KEY).open(sealed, owner)).rejects.toThrow(SealedIbanError);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['too short', btoa('test-only-short-key')],
    ['too long', btoa('test-only-key-that-is-longer-than-32-bytes')],
    ['not base64', 'test only, not base64 at all, but 44 chars!!'],
  ])('does not even start with a key that is %s, and does not repeat it', (_, key) => {
    let error: unknown;
    try {
      withKey(key);
    } catch (reason) {
      error = reason;
    }
    expect(error).toBeInstanceOf(PayoutKeyError);
    expect((error as Error).message).toBe('PAYOUT_DETAILS_KEY is not usable');
  });

  it('recognises the same request without a hash anybody could look up', async () => {
    const mark = await vault.fingerprint(IBAN);
    expect(await vault.fingerprint(IBAN)).toBe(mark);
    expect(await vault.fingerprint('CZ9455000000001011038930')).not.toBe(mark);
    expect(await withKey(OTHER_KEY).fingerprint(IBAN)).not.toBe(mark);
    const plain = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(IBAN));
    expect(atob(mark)).not.toBe(String.fromCharCode(...new Uint8Array(plain)));
  });
});
