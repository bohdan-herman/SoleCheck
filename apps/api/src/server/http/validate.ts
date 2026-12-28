import type { Context } from 'hono';
import { z } from 'zod';
import { ApiError } from '../security/errors.ts';

/**
 * Request input through the shared zod contracts (ADR: every external input is
 * validated). Failures are 400 `validation_failed` with `details.issues`
 * (path + zod's message, which never repeats the submitted value); the app
 * shows its own Czech text per field.
 */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, 'validation_failed', undefined, {
      issues: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }
  return result.data;
}

/**
 * The query string through a contract. Keys in `lists` may repeat and always
 * arrive as arrays; any other repeated key stays an array and so fails its
 * scalar schema instead of silently losing values.
 */
export function parseQuery<S extends z.ZodType>(
  c: Context,
  schema: S,
  lists: readonly (keyof z.output<S> & string)[] = [],
): z.output<S> {
  const isList = new Set<string>(lists);
  const input = Object.fromEntries(
    Object.entries(c.req.queries()).map(([key, values]) => [
      key,
      isList.has(key) || values.length > 1 ? values : values[0],
    ]),
  );
  return parseInput(schema, input);
}

/**
 * An id from the path, as Postgres writes it: compared with another id, capitals must not make it a different one.
 * Anything but a UUID cannot exist, so it answers 404 like a missing row.
 */
export function resourceId(value: string): string {
  const id = z.uuid().safeParse(value);
  if (!id.success) throw new ApiError(404, 'not_found');
  return id.data.toLowerCase();
}

/** A JSON body; an empty body counts as `{}` when the operation's body is optional. */
export async function parseJsonBody<S extends z.ZodType>(
  c: Context,
  schema: S,
  { optional = false }: { optional?: boolean } = {},
): Promise<z.output<S>> {
  const text = await c.req.text();
  if (text.trim() === '' && optional) return parseInput(schema, {});
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, 'validation_failed', undefined, {
      issues: [{ path: '', message: 'Request body is not valid JSON' }],
    });
  }
  return parseInput(schema, body);
}

/** The version in `If-Match` (api.yaml `IfMatch`), quoted like an ETag or bare; null when absent or `*`. */
export function ifMatchVersion(c: Context): number | null {
  const header = c.req.header('if-match')?.trim();
  if (header === undefined || header === '*') return null;
  const version = /^(?:"(\d{1,9})"|(\d{1,9}))$/.exec(header);
  if (!version) {
    throw new ApiError(400, 'validation_failed', undefined, {
      issues: [{ path: 'If-Match', message: 'must be the version of the listing' }],
    });
  }
  return Number(version[1] ?? version[2]);
}
