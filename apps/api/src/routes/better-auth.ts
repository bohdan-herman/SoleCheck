import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { handleGoogleCallback } from '../server/auth/google-bridge.ts';
import { browserErrorPage } from '../server/http/browser-error-page.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

/**
 * Better Auth's own HTTP routes are not exposed (architecture.md § 10.1): the
 * app uses the /api/v1/auth facade. Only Google's redirect target is mounted,
 * because Google calls it in the system browser. Mounted at
 * `/api/auth/callback`, outside /api/v1 and the REST contract.
 */
export const betterAuthCallbackRoutes = new Hono<AppEnv>().get('/google', apiRateLimit, async (c) => {
  try {
    return await handleGoogleCallback(c.get('services'), c.req.raw);
  } catch (error) {
    return browserErrorPage(c, error);
  }
});
