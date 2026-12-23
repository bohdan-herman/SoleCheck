import { Buffer } from 'node:buffer';
import type { Context } from 'hono';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from './errors.ts';

/** The `Idempotency-Key` header (api.yaml): a UUID the app makes once per decision of its user. */
export function idempotencyKey(c: Context): string {
  const key = z.uuid().safeParse(c.req.header('idempotency-key'));
  if (!key.success) {
    throw new ApiError(400, 'validation_failed', undefined, {
      issues: [{ path: 'Idempotency-Key', message: 'must be a UUID' }],
    });
  }
  return key.data.toLowerCase();
}

type Request = {
  userId: string;
  key: string;
  /** The operation without ids, e.g. `POST /admin/ai-reviews/{aiCheckId}/decision`. */
  route: string;
  /** All that decides what the request does: ids from the path and the parsed body. */
  input: Prisma.InputJsonValue;
};

async function hashOf({ route, input }: Request): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([route, input]));
  return Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
}

/**
 * Runs `action` once per user and key (architecture.md § 5.16): a repeated
 * request gets the first answer, the same key with another request is 422
 * `idempotency_mismatch`. The key is written in the transaction of the action,
 * so a failure leaves nothing behind and may be tried again, and a request
 * arriving meanwhile waits on the key's row until the first one is decided.
 */
export async function idempotently<S extends z.ZodType<Prisma.InputJsonValue>>(
  tx: Tx,
  request: Request,
  response: S,
  action: () => Promise<z.output<S>>,
): Promise<z.output<S>> {
  const { userId, key, route } = request;
  const requestHash = await hashOf(request);
  const { count } = await tx.idempotencyKey.createMany({
    data: [{ userId, key, route, requestHash }],
    skipDuplicates: true,
  });
  if (count === 0) {
    const first = await tx.idempotencyKey.findUniqueOrThrow({ where: { userId_key: { userId, key } } });
    if (first.requestHash !== requestHash) throw new ApiError(422, 'idempotency_mismatch');
    return response.parse(first.responseBody);
  }
  const body = await action();
  await tx.idempotencyKey.update({
    where: { userId_key: { userId, key } },
    data: { responseStatus: 200, responseBody: body },
  });
  return body;
}
