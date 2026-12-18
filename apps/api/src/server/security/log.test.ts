import { describe, expect, it } from 'vitest';
import { toLogLine } from './log.ts';

describe('toLogLine (architecture.md § 13.5)', () => {
  it('writes only allow-listed fields', () => {
    const line = toLogLine('info', {
      event: 'request',
      requestId: 'r-1',
      status: 200,
      email: 'jana.novakova@example.test',
      token: 'session-token-value',
      authorization: 'Bearer session-token-value',
      phone: '+420777123456',
      iban: 'CZ6508000000192000145399',
      ip: '203.0.113.7',
      body: '{"message":"ahoj"}',
    });
    expect(JSON.parse(line)).toEqual({ level: 'info', event: 'request', requestId: 'r-1', status: 200 });
  });

  it('drops objects and arrays even under an allowed key', () => {
    const line = toLogLine('error', {
      event: 'x',
      errorCode: { detail: 'Key (email)=(jana.novakova@example.test) already exists' },
      reason: { token: 'secret' },
      count: [1, 2],
    });
    expect(line).not.toContain('example.test');
    expect(line).not.toContain('secret');
    expect(JSON.parse(line)).toEqual({ level: 'error', event: 'x' });
  });

  it('drops non-finite numbers and truncates long strings', () => {
    const parsed = JSON.parse(toLogLine('warn', { durationMs: Number.NaN, route: 'x'.repeat(500) })) as {
      route: string;
      durationMs?: number;
    };
    expect(parsed.durationMs).toBeUndefined();
    expect(parsed.route).toHaveLength(120);
  });
});
