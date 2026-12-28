import { ApiErrorBody } from '@solecheck/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { specOperations } from '../../test/openapi.ts';
import { API_BASE_PATH } from '../server/http/paths.ts';
import { callApi } from '../test/api.ts';
import { randomIp } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { signedIn, type Person } from '../test/sellers.ts';

/**
 * plan.md M7.5: whoever is not an administrator gets nowhere under `/admin`.
 * The operations come from docs/api.yaml, and the contract test keeps that
 * equal to the routes, so a new one cannot be forgotten here.
 */
const prisma = testPrisma();
const operations = specOperations().filter(
  ({ path, ...operation }) => path.startsWith('/admin/') && operation['x-not-implemented-yet'] === undefined,
);
let customer: Person;

beforeAll(async () => {
  customer = await signedIn(prisma);
});
afterAll(() => prisma.$disconnect());

/** Nothing about the request is right, so that a route which looked at it first would say so. */
async function answer(method: string, path: string, token?: string): Promise<string> {
  const res = await callApi(`${API_BASE_PATH}${path.replaceAll(/\{\w+\}/g, 'x')}`, {
    method: method.toUpperCase(),
    headers: { 'cf-connecting-ip': randomIp(), ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  return `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
}

describe('every operation under /admin', () => {
  it('is in the list', () => {
    expect(operations.length).toBeGreaterThanOrEqual(15);
  });

  it.each(operations.map(({ method, path }) => [method, path]))('%s %s', async (method, path) => {
    expect(await answer(method, path)).toBe('401 unauthenticated');
    expect(await answer(method, path, customer.token)).toBe('403 forbidden');
  });
});
