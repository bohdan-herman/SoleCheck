import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import wranglerJsonc from '../wrangler.jsonc?raw';

/** `wrangler.jsonc` without its comments, which stand on lines of their own, and trailing commas. */
const config: unknown = JSON.parse(
  wranglerJsonc.replaceAll(/^\s*\/\/.*$/gm, '').replaceAll(/,(?=\s*[}\]])/g, ''),
);
const Observability = z.object({
  logs: z.object({ invocation_logs: z.boolean() }),
  redact_query_string: z.boolean(),
});
const Config = z.object({
  observability: Observability,
  env: z.record(z.string(), z.object({ observability: z.undefined().optional() })),
});

describe('the logs of Cloudflare (architecture.md § 13.5)', () => {
  it('have no URL with a ticket, a state or a code in it, in no environment', () => {
    // Each environment inherits `observability` as long as it has none of its own.
    const { observability, env } = Config.parse(config);
    expect(observability.logs.invocation_logs).toBe(false);
    expect(observability.redact_query_string).toBe(true);
    expect(Object.keys(env)).toEqual(['preview']);
  });
});
