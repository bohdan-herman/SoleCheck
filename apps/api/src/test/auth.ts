import { AuthSession } from '@solecheck/contracts';
import { expect } from 'vitest';
import { callApi } from './api.ts';

/** A fresh client IP per call keeps tests out of each other's RL_AUTH budget. */
export function randomIp(): string {
  const byte = () => Math.floor(Math.random() * 254) + 1;
  return `10.${byte()}.${byte()}.${byte()}`;
}

type CallOptions = { ip?: string; token?: string; method?: string };

/** A JSON request through the Worker as the app sends it. */
export function apiJson(path: string, body?: unknown, options: CallOptions = {}): Promise<Response> {
  const headers = new Headers({
    'cf-connecting-ip': options.ip ?? randomIp(),
    'user-agent': 'SoleCheck-test',
  });
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (options.token) headers.set('authorization', `Bearer ${options.token}`);
  return callApi(`/api/v1${path}`, {
    method: options.method ?? (body === undefined ? 'GET' : 'POST'),
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export const STRONG_PASSWORD = 'Modre-Tenisky-Na-Kolotoci-7';

export function uniqueEmail(): string {
  return `user-${crypto.randomUUID()}@example.test`;
}

/** Registers a fictional user over the API and returns the session. */
export async function registerUser(email = uniqueEmail(), password = STRONG_PASSWORD) {
  const res = await apiJson('/auth/register', { email, password, name: 'Jana Testovací', acceptTerms: true });
  expect(res.status).toBe(201);
  const session = AuthSession.parse(await res.json());
  return { email, password, session, token: session.token };
}
