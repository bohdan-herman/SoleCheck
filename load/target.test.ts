import { describe, expect, it } from 'vitest';
import { allowedSocket, allowedTarget, assertTestEnvironment } from './target.js';

describe('allowedTarget', () => {
  it.each([
    ['https://solecheck-preview.someone.workers.dev', 'https://solecheck-preview.someone.workers.dev'],
    ['https://solecheck-preview.someone.workers.dev/', 'https://solecheck-preview.someone.workers.dev'],
    ['http://localhost:8787', 'http://localhost:8787'],
    ['http://127.0.0.1:8787/', 'http://127.0.0.1:8787'],
  ])('lets %s through', (value, address) => {
    expect(allowedTarget(value)).toBe(address);
  });

  it.each([
    // Production.
    'https://solecheck.someone.workers.dev',
    'https://solecheck.cz',
    'HTTPS://SOLECHECK.someone.workers.dev',
    // Only looks like the preview.
    'http://solecheck-preview.someone.workers.dev',
    'https://solecheck-preview.someone.workers.dev.evil.example',
    'https://solecheck-preview.someone.workers.dev@solecheck.someone.workers.dev',
    'https://solecheck.someone.workers.dev/#https://solecheck-preview.someone.workers.dev',
    'https://solecheck-preview.someone.workers.dev/api/v1',
    'https://solecheck-preview.someone.workers.dev\nhttps://solecheck.someone.workers.dev',
    'http://localhost.evil.example',
    '',
    undefined,
  ])('refuses %j', (value) => {
    expect(() => allowedTarget(value)).toThrow('BASE_URL must be');
  });
});

describe('allowedSocket', () => {
  const base = 'https://solecheck-preview.someone.workers.dev';

  it('is the one of the same Worker', () => {
    const url = 'wss://solecheck-preview.someone.workers.dev/api/v1/realtime';
    expect(allowedSocket(base, url)).toBe(url);
    expect(allowedSocket('http://localhost:8787', 'ws://localhost:8787/api/v1/realtime')).toBe(
      'ws://localhost:8787/api/v1/realtime',
    );
    expect(() => allowedSocket(base, 'wss://solecheck.someone.workers.dev/api/v1/realtime')).toThrow();
  });
});

describe('assertTestEnvironment', () => {
  const test = { stripePublishableKeyHint: 'pk_test' };

  it('believes the Worker, not its address', () => {
    expect(() => {
      assertTestEnvironment({ env: 'preview' }, test);
    }).not.toThrow();
    for (const env of ['production', undefined]) {
      expect(() => {
        assertTestEnvironment({ env }, test);
      }).toThrow('not a test environment');
    }
    expect(() => {
      assertTestEnvironment({ env: 'preview' }, { stripePublishableKeyHint: 'pk_live' });
    }).toThrow('test mode');
  });
});
