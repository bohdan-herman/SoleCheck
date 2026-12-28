import { Buffer } from 'node:buffer';
import { z } from 'zod';

/**
 * Bank account numbers are stored only encrypted (architecture.md § 5.15,
 * § 8.4): AES-256-GCM, a random IV for every row, as `v1:iv:ciphertext`. Whose
 * number it is goes in as additional data, so one copied into the row of
 * somebody else cannot be read there.
 *
 * `v1` names the key. For a new one add `v2` with a secret of its own and make
 * it CURRENT: rows written before stay readable as long as the old secret is
 * there, and are written with the new one the next time.
 */
const KEY_NAMES = { v1: 'PAYOUT_DETAILS_KEY' } as const satisfies Record<string, keyof Env>;
type KeyVersion = keyof typeof KEY_NAMES;
const CURRENT: KeyVersion = 'v1';

const KEY_BYTES = 32;
const IV_BYTES = 12;
/** Base64 of exactly 32 bytes. */
const KeyText = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9+/]{43}=$/);
const Sealed = /^(v\d+):([A-Za-z0-9+/=]+):([A-Za-z0-9+/=]+)$/;

/** The secret is missing or is not 32 bytes in base64: nothing about bank accounts works then. */
export class PayoutKeyError extends Error {
  override readonly name = 'PayoutKeyError';
}

/** What is stored cannot be read: another key, another owner, or a damaged row. */
export class SealedIbanError extends Error {
  override readonly name = 'SealedIbanError';
}

/** Whose number it is and where it is written; one from another place does not open. */
export type IbanOwner = { userId: string; payoutId?: string };

export type IbanVault = {
  seal(iban: string, owner: IbanOwner): Promise<string>;
  open(sealed: string, owner: IbanOwner): Promise<string>;
  /**
   * Tells whether two requests are the same without keeping what was in them.
   * Not a plain hash: there are few enough account numbers to try them all.
   */
  fingerprint(text: string): Promise<string>;
};

function readKey(env: Env, version: KeyVersion): Uint8Array<ArrayBuffer> {
  const text = KeyText.safeParse(env[KEY_NAMES[version]]);
  const bytes = text.success ? new Uint8Array(Buffer.from(text.data, 'base64')) : null;
  // Only the name: the value, however wrong, may be a part of the real one.
  if (bytes?.length !== KEY_BYTES) throw new PayoutKeyError(`${KEY_NAMES[version]} is not usable`);
  return bytes;
}

const isKnown = (version: string): version is KeyVersion => Object.hasOwn(KEY_NAMES, version);

const additionalData = (version: KeyVersion, { userId, payoutId }: IbanOwner) =>
  new TextEncoder().encode(
    [version, payoutId === undefined ? 'details' : `payout:${payoutId}`, userId].join('|'),
  );

/** Throws at once when the current key is not usable, before anything else is done. */
export function createIbanVault(env: Env): IbanVault {
  const current = readKey(env, CURRENT);
  const cipherKey = (version: KeyVersion, usage: 'encrypt' | 'decrypt') =>
    crypto.subtle.importKey('raw', readKey(env, version), 'AES-GCM', false, [usage]);

  return {
    async seal(iban, owner) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const ciphertext = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: additionalData(CURRENT, owner) },
        await cipherKey(CURRENT, 'encrypt'),
        new TextEncoder().encode(iban),
      );
      return [CURRENT, Buffer.from(iv).toString('base64'), Buffer.from(ciphertext).toString('base64')].join(
        ':',
      );
    },

    async open(sealed, owner) {
      const [, version = '', iv = '', ciphertext = ''] = Sealed.exec(sealed) ?? [];
      if (!isKnown(version)) throw new SealedIbanError('unknown format');
      const key = await cipherKey(version, 'decrypt');
      try {
        const plain = await crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: new Uint8Array(Buffer.from(iv, 'base64')),
            additionalData: additionalData(version, owner),
          },
          key,
          new Uint8Array(Buffer.from(ciphertext, 'base64')),
        );
        return new TextDecoder().decode(plain);
      } catch {
        throw new SealedIbanError('cannot be opened');
      }
    },

    async fingerprint(text) {
      const secret = await crypto.subtle.importKey('raw', current, 'HKDF', false, ['deriveKey']);
      // A key of its own, so that the one of the cipher serves nothing else.
      const key = await crypto.subtle.deriveKey(
        {
          name: 'HKDF',
          hash: 'SHA-256',
          salt: new Uint8Array(),
          info: new TextEncoder().encode('request-fingerprint'),
        },
        secret,
        { name: 'HMAC', hash: 'SHA-256', length: 256 },
        false,
        ['sign'],
      );
      const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
      return Buffer.from(mac).toString('base64');
    },
  };
}
