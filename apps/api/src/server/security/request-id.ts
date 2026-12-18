import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../env.ts';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** A fresh server-side id per request, echoed to the client for support. Incoming ids are ignored. */
export const requestId = createMiddleware<AppEnv>(async (c, next) => {
  const id = crypto.randomUUID();
  c.set('requestId', id);
  await next();
  c.res.headers.set(REQUEST_ID_HEADER, id);
});
