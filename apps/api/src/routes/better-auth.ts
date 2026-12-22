import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';

/**
 * Better Auth's own HTTP routes are not exposed (architecture.md § 10.1): the
 * app uses the /api/v1/auth facade. Only Google's redirect target is mounted,
 * because Google calls it in the system browser. Mounted at
 * `/api/auth/callback`, outside /api/v1 and the REST contract.
 */
export const betterAuthCallbackRoutes = new Hono<AppEnv>().get('/google', (c) =>
  c.get('services').auth.handler(c.req.raw),
);
