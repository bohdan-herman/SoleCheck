import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from './cursor.ts';

/** Microseconds matter: rows of one transaction have the same time, down to the last digit. */
const Timestamp = z.string().regex(/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);

/** Where a row stands in a list by time: `key` comes from `timeKey`. */
export const Position = z.object({ key: Timestamp.pipe(z.iso.datetime()), id: z.uuid() });
export type Position = z.infer<typeof Position>;

/** The time of a row as `Position.key`. */
export const timeKey = (column: Prisma.Sql) =>
  Prisma.sql`to_char(${column} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * One page of a list by time and id. `load` returns the rows after `at` in the
 * order of the list, `limit + 1` of them: the last one only tells whether there
 * is another page. `query` is all that decides about the list.
 */
export async function pageOf<Row extends Position>(
  query: Readonly<Record<string, unknown>> & { cursor?: string | undefined; limit: number },
  load: (at: Position | null) => Promise<Row[]>,
): Promise<{ rows: Row[]; nextCursor: string | null }> {
  const fingerprint = await queryFingerprint(query);
  const at = query.cursor === undefined ? null : decodeCursor(query.cursor, fingerprint, Position);
  const found = await load(at);
  const rows = found.slice(0, query.limit);
  const last = rows.at(-1);
  const nextCursor =
    last && found.length > query.limit ? encodeCursor(fingerprint, { key: last.key, id: last.id }) : null;
  return { rows, nextCursor };
}
