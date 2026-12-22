import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { HealthResponse } from '@solecheck/contracts';
import { ApiError, errorMessage, InvalidResponseError, NetworkError, requestJson } from './client';

const BASE = 'https://api.example.test';
const fetchHealth = (baseUrl: string) => requestJson('/health', HealthResponse, { baseUrl });
const fetchMock = jest.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

beforeEach(() => {
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  fetchMock.mockReset();
});

describe('requestJson', () => {
  it('calls /api/v1 and parses the answer with the shared contract', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: 'ok', env: 'preview', version: '0.1.0' }));
    await expect(fetchHealth(BASE)).resolves.toEqual({ status: 'ok', env: 'preview', version: '0.1.0' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/api/v1/health`);
  });

  it('turns the Error envelope into a typed ApiError', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, {
        error: {
          code: 'listing_unavailable',
          message: 'Jeden z párů už není k dispozici.',
          requestId: 'req-1',
          details: { listingIds: ['0193f0a0-0000-7000-8000-00000000000a'] },
        },
      }),
    );
    const error = await requestJson('/checkout', HealthResponse, {
      baseUrl: BASE,
      method: 'POST',
      body: {},
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: 'listing_unavailable',
      message: 'Jeden z párů už není k dispozici.',
      requestId: 'req-1',
      details: { listingIds: ['0193f0a0-0000-7000-8000-00000000000a'] },
    });
  });

  it('gives a non-envelope error body the generic code of its status and a Czech text', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    const error = await fetchHealth(BASE).catch((e: unknown) => e);
    expect(error).toMatchObject({
      status: 502,
      code: 'internal_error',
      message: 'Něco se pokazilo. Zkuste to znovu.',
    });

    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    expect(await fetchHealth(BASE).catch((e: unknown) => e)).toMatchObject({ code: 'unauthenticated' });
  });

  it('reports a missing connection as NetworkError', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const error = await fetchHealth(BASE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect(errorMessage(error)).toBe('Nepodařilo se spojit se serverem. Zkontrolujte připojení.');
  });

  it('rejects a 2xx body that breaks the contract', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: 'maybe' }));
    const error = await fetchHealth(BASE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidResponseError);
    expect(errorMessage(error)).toBe('Něco se pokazilo. Zkuste to znovu.');
  });
});
