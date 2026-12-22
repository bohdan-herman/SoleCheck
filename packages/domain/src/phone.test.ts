import { describe, expect, it } from 'vitest';
import { formatPhone, normalizePhone } from './phone.ts';

describe('normalizePhone (plan.md M1.6)', () => {
  it('adds +420 to a nine-digit Czech number with spaces', () => {
    expect(normalizePhone('777 123 456')).toBe('+420777123456');
    expect(normalizePhone('777123456')).toBe('+420777123456');
  });

  it('keeps numbers that already carry a country code', () => {
    expect(normalizePhone('+420 777 123 456')).toBe('+420777123456');
    expect(normalizePhone('00421 905 123 456')).toBe('+421905123456');
    expect(normalizePhone('+49 (30) 123-4567')).toBe('+49301234567');
  });

  it('rejects what cannot be a phone number', () => {
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone('777 123')).toBeNull();
    expect(normalizePhone('+0777123456')).toBeNull();
    expect(normalizePhone('telefon')).toBeNull();
    expect(normalizePhone('+1234567890123456')).toBeNull();
  });
});

describe('formatPhone', () => {
  it('groups Czech numbers by three', () => {
    expect(formatPhone('+420777123456')).toBe('+420 777 123 456');
    expect(formatPhone('+421905123456')).toBe('+421905123456');
  });
});
