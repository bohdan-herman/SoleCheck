import { z } from 'zod';
import { ApiError } from '../security/errors.ts';
import { sha256Base64Url } from '../auth/tokens.ts';

/**
 * Keyset cursors (api.yaml: opaque, valid only with the same filters and
 * sort). A cursor is client input like any other: the position is parsed with
 * a schema and only ever reaches SQL as parameters. It is not signed, because
 * a forged position shows nothing the same query without it would not.
 */
const Envelope = z.strictObject({ f: z.string().max(64), p: z.unknown() });

function invalidCursor(): ApiError {
  return new ApiError(400, 'validation_failed', undefined, {
    issues: [{ path: 'cursor', message: 'Invalid cursor for this query' }],
  });
}

/** Short digest of everything the content and order of the pages depend on: not the place in them. */
export async function queryFingerprint(query: Readonly<Record<string, unknown>>): Promise<string> {
  const entries = Object.entries(query)
    .filter(([key, value]) => key !== 'cursor' && key !== 'limit' && value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => [
      key,
      Array.isArray(value) ? [...(value as unknown[])].map(String).sort() : value,
    ]);
  return (await sha256Base64Url(JSON.stringify(entries))).slice(0, 16);
}

export function encodeCursor(fingerprint: string, position: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ f: fingerprint, p: position }));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/** The position inside `cursor`; 400 when it is malformed or belongs to another query. */
export function decodeCursor<S extends z.ZodType>(
  cursor: string,
  fingerprint: string,
  position: S,
): z.output<S> {
  let decoded: unknown;
  try {
    const binary = atob(cursor.replaceAll('-', '+').replaceAll('_', '/'));
    decoded = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
  } catch {
    throw invalidCursor();
  }
  const envelope = Envelope.safeParse(decoded);
  if (!envelope.success || envelope.data.f !== fingerprint) throw invalidCursor();
  const parsed = position.safeParse(envelope.data.p);
  if (!parsed.success) throw invalidCursor();
  return parsed.data;
}
