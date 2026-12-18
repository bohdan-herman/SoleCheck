import { ApiErrorBody, HealthResponse, PublicConfig } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { app, MAX_JSON_BODY_BYTES } from './app.ts';
import type { AppEnv } from './env.ts';
import { ApiError, onError } from './server/security/errors.ts';
import { DEFAULT_CACHE_CONTROL, SECURITY_HEADERS } from './server/security/headers.ts';
import { requestId } from './server/security/request-id.ts';
import { callApi } from './test/api.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function expectSecurityHeaders(res: Response) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS))
    expect(res.headers.get(name), name).toBe(value);
  expect(res.headers.get('Cache-Control')).toBe(DEFAULT_CACHE_CONTROL);
  expect(res.headers.get('X-Request-Id')).toMatch(UUID);
  // Native app only: no CORS at all (architecture.md § 13.4).
  expect([...res.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([]);
}

async function errorOf(res: Response) {
  const body = ApiErrorBody.parse(await res.json());
  expect(body.error.requestId).toBe(res.headers.get('X-Request-Id'));
  return body.error;
}

describe('GET /api/v1/health', () => {
  it('answers {status: ok} by the contract with security headers', async () => {
    const res = await callApi('/api/v1/health');
    expect(res.status).toBe(200);
    expect(HealthResponse.parse(await res.json())).toMatchObject({ status: 'ok', env: 'development' });
    expectSecurityHeaders(res);
  });

  it('ignores a client-supplied request id', async () => {
    const res = await callApi('/api/v1/health', { headers: { 'X-Request-Id': 'attacker-chosen' } });
    expect(res.headers.get('X-Request-Id')).toMatch(UUID);
  });
});

describe('GET /api/v1/config', () => {
  it('answers the public business configuration', async () => {
    const res = await callApi('/api/v1/config');
    expect(res.status).toBe(200);
    expect(PublicConfig.parse(await res.json())).toEqual({
      shippingFeeCzk: 100,
      reservationMinutes: 20,
      payoutMinCzk: 200,
      autoDeliveryDays: 14,
      aiReviewThresholdPct: 90,
      shippingMethods: ['zasilkovna', 'ppl', 'balikovna'],
      termsVersion: 'draft-1',
      stripePublishableKeyHint: 'pk_test',
    });
  });
});

describe('error envelope', () => {
  it('answers unknown routes with 404 not_found in the Error format', async () => {
    const res = await callApi('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe('not_found');
    expectSecurityHeaders(res);
  });

  it('answers routes outside /api with 404 too', async () => {
    const res = await callApi('/');
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe('not_found');
  });

  it('rejects JSON bodies over 64 KiB with 413 before any route runs', async () => {
    const res = await callApi('/api/v1/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'x'.repeat(MAX_JSON_BODY_BYTES + 1),
    });
    expect(res.status).toBe(413);
    expect((await errorOf(res)).code).toBe('payload_too_large');
  });

  it('accepts a body of exactly 64 KiB (and then routes it)', async () => {
    const res = await callApi('/api/v1/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'x'.repeat(MAX_JSON_BODY_BYTES),
    });
    expect(res.status).toBe(404);
  });

  it('turns a broken configuration into 500 internal_error without details', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await app.request('/api/v1/health', {}, { ...env, SHIPPING_FEE_CZK: 'many' });
    expect(res.status).toBe(500);
    const body = await errorOf(res);
    expect(body).toMatchObject({ code: 'internal_error', message: 'Něco se pokazilo. Zkuste to znovu.' });
    expect(JSON.stringify(body)).not.toContain('SHIPPING_FEE_CZK');
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});

describe('onError', () => {
  const probe = new Hono<AppEnv>()
    .use(requestId)
    .get('/expected', () => {
      throw new ApiError(409, 'invalid_state', undefined, {
        listingIds: ['0193f0a0-0000-7000-8000-00000000000a'],
      });
    })
    .get('/unexpected', () => {
      throw new Error('duplicate key value: Key (email)=(jana.novakova@example.test)');
    })
    .onError(onError);

  it('answers an ApiError with its code, Czech message and details', async () => {
    const res = await probe.request('/expected');
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toMatchObject({
      code: 'invalid_state',
      message: 'Stav se mezitím změnil.',
      details: { listingIds: ['0193f0a0-0000-7000-8000-00000000000a'] },
    });
  });

  it('hides unexpected errors behind internal_error and logs no message text', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await probe.request('/unexpected');
    expect(res.status).toBe(500);
    const body = await errorOf(res);
    expect(body.code).toBe('internal_error');
    expect(JSON.stringify(body)).not.toContain('example.test');
    const logged = error.mock.calls.flat().join('\n');
    expect(logged).toContain('unhandled_error');
    expect(logged).not.toContain('example.test');
    error.mockRestore();
  });
});
