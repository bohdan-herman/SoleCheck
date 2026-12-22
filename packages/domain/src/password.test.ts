import { describe, expect, it } from 'vitest';
import { isCommonPassword, newPasswordProblem } from './password-blocklist.ts';
import { COMMON_PASSWORDS_DATA } from './password-blocklist.data.ts';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordLengthProblem } from './password.ts';

describe('password length (architecture.md § 10.2)', () => {
  it('accepts 10 to 128 characters', () => {
    expect(passwordLengthProblem('a'.repeat(PASSWORD_MIN_LENGTH))).toBeNull();
    expect(passwordLengthProblem('a'.repeat(PASSWORD_MAX_LENGTH))).toBeNull();
  });

  it('rejects shorter and longer passwords', () => {
    expect(passwordLengthProblem('a'.repeat(9))).toBe('too_short');
    expect(passwordLengthProblem('')).toBe('too_short');
    expect(passwordLengthProblem('a'.repeat(129))).toBe('too_long');
  });
});

describe('common passwords', () => {
  it('holds 10 000 unique lower-case entries of the allowed length', () => {
    const entries = COMMON_PASSWORDS_DATA.split('\n');
    expect(entries).toHaveLength(10_000);
    expect(new Set(entries).size).toBe(10_000);
    for (const entry of entries) {
      expect(entry).toBe(entry.toLowerCase());
      expect(passwordLengthProblem(entry)).toBeNull();
    }
  });

  it('finds well-known passwords regardless of case', () => {
    expect(isCommonPassword('qwertyuiop')).toBe(true);
    expect(isCommonPassword('1234567890')).toBe(true);
    expect(isCommonPassword('Password123')).toBe(true);
  });

  it('lets an unusual passphrase through', () => {
    expect(isCommonPassword('modrá-tenisky-na-kolotoči')).toBe(false);
  });
});

describe('newPasswordProblem', () => {
  it('reports length before commonness', () => {
    expect(newPasswordProblem('qwerty')).toBe('too_short');
    expect(newPasswordProblem('qwertyuiop')).toBe('common');
    expect(newPasswordProblem('Kolo-Na-Zahrade-42')).toBeNull();
  });
});
