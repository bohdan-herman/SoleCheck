import { describe, expect, it } from 'vitest';
import { findLeaks, isEnvFile, secretMarkers } from './bundle-secrets.ts';

describe('secretMarkers', () => {
  it('picks secret-looking variables and ignores plain settings', () => {
    const text = [
      '# comment',
      'APP_ENV=development',
      'BETTER_AUTH_SECRET="s3cr3t-value-123"',
      "export DATABASE_URL='postgresql://owner:pw@localhost:5432/db'",
      'LOG_HASH_SALT=short',
      'EXPO_PUBLIC_PACKETA_API_KEY=0123456789abcdef',
      'PUBLIC_BASE_URL=http://localhost:8787',
    ].join('\n');
    expect(secretMarkers('.dev.vars', text).map((m) => [m.name, m.value])).toEqual([
      ['BETTER_AUTH_SECRET', 's3cr3t-value-123'],
      ['DATABASE_URL', 'postgresql://owner:pw@localhost:5432/db'],
    ]);
  });
});

describe('findLeaks', () => {
  const markers = secretMarkers('.env', 'SOLECHECK_CANARY=canary-7f3a9c1e');

  it('reports a leaked value by name, never by value', () => {
    const leaks = findLeaks('index.js', 'const x = "canary-7f3a9c1e";', markers);
    expect(leaks).toEqual([{ file: 'index.js', what: 'value of SOLECHECK_CANARY from .env' }]);
    expect(JSON.stringify(leaks)).not.toContain('canary-7f3a9c1e');
  });

  it('flags connection strings with credentials and private keys', () => {
    expect(findLeaks('a.js', 'postgres://app:hunter2@db.example:5432/x', []).map((l) => l.what)).toEqual([
      'postgres URL with a password',
    ]);
    // Assembled at runtime so secret scanners do not mistake this synthetic fixture for a key.
    const pem = ['-----BEGIN RSA', 'PRIVATE KEY-----\n'].join(' ') + 'MIIEowIBAAKCAQEA'.repeat(4);
    expect(findLeaks('b.js', pem, []).map((l) => l.what)).toEqual(['private key block']);
  });

  it('accepts a clean bundle, a password-less URL and a PEM header check in library code', () => {
    expect(findLeaks('c.js', 'connect("postgresql://localhost/db")', markers)).toEqual([]);
    expect(findLeaks('d.js', 'pkcs8.indexOf("-----BEGIN PRIVATE KEY-----") !== 0', [])).toEqual([]);
  });
});

describe('isEnvFile', () => {
  it.each([
    ['.env', true],
    ['.env.local', true],
    ['.dev.vars', true],
    ['.dev.vars.preview', true],
    ['env.js', false],
    ['theme.js', false],
  ])('%s → %s', (name, expected) => {
    expect(isEnvFile(name)).toBe(expected);
  });
});
