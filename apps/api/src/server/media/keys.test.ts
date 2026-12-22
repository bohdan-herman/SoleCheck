import { describe, expect, it } from 'vitest';
import { mediaUrl, parseMediaKey } from './keys.ts';

const A = '0199f0a0-1111-7000-8000-000000000001';
const B = '0199f0a0-2222-7000-8000-000000000002';

describe('media keys (architecture.md § 12)', () => {
  it.each([
    [`listings/${A}/${B}.jpg`, 'listings', 'image/jpeg'],
    [`listings/${A}/${B}_t.jpg`, 'listings', 'image/jpeg'],
    [`products/${A}/${B}.webp`, 'products', 'image/webp'],
    [`chat/${A}/${B}.png`, 'chat', 'image/png'],
  ])('accepts %s', (key, kind, contentType) => {
    expect(parseMediaKey(key)).toEqual({ key, kind, ownerId: A, contentType });
  });

  it.each([
    '',
    `private/${A}/${B}.jpg`,
    `listings/../${A}/${B}.jpg`,
    `listings/${A}/${B}.svg`,
    `listings/${A}/${B}_T.jpg`,
    `listings/${A}/${B}.jpg\n`,
    `listings/${A.toUpperCase()}/${B}.jpg`.replace('0199F0A0', '0199F0AZ'),
    `listings/${'-'.repeat(36)}/${B}.jpg`,
    `listings/${A}/${B}.jpg/extra`,
    `/listings/${A}/${B}.jpg`,
  ])('refuses %j', (key) => {
    expect(parseMediaKey(key)).toBeNull();
  });

  it('puts the whole key into one path segment', () => {
    expect(mediaUrl('https://api.test', `listings/${A}/${B}.jpg`)).toBe(
      `https://api.test/api/v1/media/listings%2F${A}%2F${B}.jpg`,
    );
  });
});
