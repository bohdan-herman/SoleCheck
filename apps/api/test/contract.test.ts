import { ApiErrorCode } from '@solecheck/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { app, MAX_JSON_BODY_BYTES } from '../src/app.ts';
import { API_BASE_PATH } from '../src/server/http/paths.ts';
import { callApi } from '../src/test/api.ts';
import { ERROR_SCHEMA, responseSchemaPointer, spec, specOperations, validateAgainst } from './openapi.ts';

/**
 * plan.md M0.9 / architecture.md § 15: Hono routes and docs/api.yaml list the
 * same operations, and real responses pass the api.yaml schemas. Operations
 * of later blocks carry `x-not-implemented-yet: <task>` until they ship.
 */

/** `/api/v1/listings/:listingId{[0-9a-f-]+}` → `/listings/{listingId}`. */
function toSpecPath(honoPath: string): string {
  return honoPath.slice(API_BASE_PATH.length).replace(/:(\w+)(\{[^}]*\})?/g, '{$1}');
}

function honoOperations(): string[] {
  const keys = app.routes
    .filter((r) => r.method !== 'ALL' && r.path.startsWith(`${API_BASE_PATH}/`))
    .map((r) => `${r.method.toLowerCase()} ${toSpecPath(r.path)}`);
  return [...new Set(keys)].sort();
}

const key = (o: { method: string; path: string }) => `${o.method} ${o.path}`;

describe('routes ↔ docs/api.yaml', () => {
  const operations = specOperations();

  it('documents every Hono route in api.yaml', () => {
    const documented = new Set(operations.map(key));
    expect(honoOperations().filter((op) => !documented.has(op))).toEqual([]);
  });

  it('implements every api.yaml operation not marked x-not-implemented-yet', () => {
    const implemented = new Set(honoOperations());
    const missing = operations.filter(
      (o) => o['x-not-implemented-yet'] === undefined && !implemented.has(key(o)),
    );
    expect(missing.map((o) => `${key(o)} (${o.operationId})`)).toEqual([]);
  });

  it('drops the x-not-implemented-yet mark once an operation is implemented', () => {
    const implemented = new Set(honoOperations());
    const stale = operations.filter(
      (o) => o['x-not-implemented-yet'] !== undefined && implemented.has(key(o)),
    );
    expect(stale.map((o) => o.operationId)).toEqual([]);
  });

  it('names a plan.md task in every x-not-implemented-yet mark', () => {
    for (const o of operations) {
      if (o['x-not-implemented-yet'] !== undefined)
        expect(o['x-not-implemented-yet'], o.operationId).toMatch(/^M\d\.\d+$/);
    }
  });

  it('keeps the error codes of @solecheck/contracts equal to api.yaml', () => {
    const YamlCodes = z.object({
      properties: z.object({
        error: z.object({ properties: z.object({ code: z.object({ enum: z.array(z.string()) }) }) }),
      }),
    });
    const yamlCodes = YamlCodes.parse(spec.components.schemas.Error).properties.error.properties.code.enum;
    expect([...ApiErrorCode.options].sort()).toEqual([...yamlCodes].sort());
  });
});

describe('responses match the api.yaml schemas', () => {
  async function expectContract(method: string, path: string, init?: RequestInit) {
    const res = await callApi(`${API_BASE_PATH}${path}`, { method: method.toUpperCase(), ...init });
    const pointer = responseSchemaPointer(method, path, res.status);
    expect(validateAgainst(pointer, await res.json()), `${method} ${path} → ${res.status}`).toEqual([]);
  }

  it('GET /health → 200', async () => {
    await expectContract('get', '/health');
  });

  it('GET /config → 200', async () => {
    await expectContract('get', '/config');
  });

  it('an unknown route → 404 Error', async () => {
    const res = await callApi(`${API_BASE_PATH}/no-such-route`);
    expect(res.status).toBe(404);
    expect(validateAgainst(ERROR_SCHEMA, await res.json())).toEqual([]);
  });

  it('an oversized JSON body → 413 Error', async () => {
    const res = await callApi(`${API_BASE_PATH}/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'x'.repeat(MAX_JSON_BODY_BYTES + 1),
    });
    expect(res.status).toBe(413);
    expect(validateAgainst(ERROR_SCHEMA, await res.json())).toEqual([]);
  });

  it('rejects a body that breaks the schema (the validator is not a no-op)', () => {
    expect(
      validateAgainst(responseSchemaPointer('get', '/health', 200), { status: 'ok', env: 'staging' }),
    ).not.toEqual([]);
    expect(
      validateAgainst(ERROR_SCHEMA, { error: { code: 'teapot', message: 'x', requestId: 'r' } }),
    ).not.toEqual([]);
  });
});
