import { jest } from '@jest/globals';
import type { AuthSession, Me } from '@solecheck/contracts';

export const API_BASE = 'https://api.example.test';

export type FetchMock = jest.Mock<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>;

/** Replaces global fetch for one test file. */
export function installFetch(): FetchMock {
  const mock: FetchMock = jest.fn();
  process.env.EXPO_PUBLIC_API_BASE_URL = API_BASE;
  globalThis.fetch = mock;
  return mock;
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

export function apiError(status: number, code: string, headers: Record<string, string> = {}): Response {
  return json(status, { error: { code, message: 'server text', requestId: 'req-1' } }, headers);
}

export function noContent(status = 204): Response {
  return new Response(null, { status });
}

export const ME: Me = {
  id: '0193f0a0-0000-7000-8000-00000000000a',
  email: 'jana@example.test',
  emailVerified: true,
  name: 'Jana Nováková',
  phone: null,
  role: 'customer',
  hasPassword: true,
  providers: ['credential'],
  createdAt: '2026-12-01T10:00:00.000Z',
};

export function authSession(user: Partial<Me> = {}): AuthSession {
  return {
    token: 'session-token.signature',
    expiresAt: '2027-01-20T10:00:00.000Z',
    user: { ...ME, ...user },
  };
}

/** The JSON body of the n-th fetch call. */
export function bodyOf(mock: FetchMock, call = 0): unknown {
  const init = mock.mock.calls[call]?.[1];
  return typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
}

export function urlOf(mock: FetchMock, call = 0): string {
  const input = mock.mock.calls[call]?.[0];
  if (input === undefined) return '';
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}
