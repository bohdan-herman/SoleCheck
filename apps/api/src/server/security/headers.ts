import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../env.ts';

/**
 * Headers on every API response (architecture.md § 13.4). The API serves only
 * the native app: no CORS headers at all, JSON that nothing may frame or run.
 */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
} as const satisfies Record<string, string>;

/** Private by default; public media and the catalogue set their own Cache-Control, which an error never keeps. */
export const DEFAULT_CACHE_CONTROL = 'no-store';

/** The public catalogue (architecture.md § 13.4): the app may keep it but asks again every time. */
export const CATALOG_CACHE_CONTROL = 'private, max-age=0';

export const securityHeaders = createMiddleware<AppEnv>(async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(name, value);
  // A route sets its own before it knows whether it will succeed.
  const isError = c.res.status >= 400;
  if (isError || !c.res.headers.has('Cache-Control'))
    c.res.headers.set('Cache-Control', DEFAULT_CACHE_CONTROL);
});
