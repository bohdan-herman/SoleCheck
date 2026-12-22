import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { readConfig } from './config.ts';
import type { AppEnv } from './env.ts';
import { authRoutes } from './routes/auth.ts';
import { betterAuthCallbackRoutes } from './routes/better-auth.ts';
import { catalogRoutes } from './routes/catalog.ts';
import { configRoutes } from './routes/config.ts';
import { healthRoutes } from './routes/health.ts';
import { listingRoutes } from './routes/listings.ts';
import { meRoutes } from './routes/me.ts';
import { mediaRoutes } from './routes/media.ts';
import { API_BASE_PATH } from './server/http/paths.ts';
import { errorResponse, notFound, onError } from './server/security/errors.ts';
import { securityHeaders } from './server/security/headers.ts';
import { requestLogger } from './server/security/log.ts';
import { requestId } from './server/security/request-id.ts';
import { RequestServices } from './server/services.ts';
import { BETTER_AUTH_BASE_PATH } from './server/auth/better-auth.ts';

/** JSON request bodies are small (architecture.md § 13.4); photo uploads get their own limit (§ 12). */
export const MAX_JSON_BODY_BYTES = 64 * 1024;

const jsonBodyLimit = bodyLimit({
  maxSize: MAX_JSON_BODY_BYTES,
  onError: (c) => errorResponse(c, 413, 'payload_too_large'),
});

export const app = new Hono<AppEnv>()
  .use(requestId, requestLogger, securityHeaders)
  .use('/api/*', jsonBodyLimit)
  .use('/api/*', async (c, next) => {
    c.set('config', readConfig(c.env));
    const services = new RequestServices(c.env);
    c.set('services', services);
    try {
      await next();
    } finally {
      c.executionCtx.waitUntil(services.dispose());
    }
  })
  .route(`${API_BASE_PATH}/health`, healthRoutes)
  .route(`${API_BASE_PATH}/config`, configRoutes)
  .route(`${API_BASE_PATH}/auth`, authRoutes)
  .route(`${API_BASE_PATH}/me`, meRoutes)
  .route(API_BASE_PATH, catalogRoutes)
  .route(`${API_BASE_PATH}/listings`, listingRoutes)
  .route(`${API_BASE_PATH}/media`, mediaRoutes)
  .route(`${BETTER_AUTH_BASE_PATH}/callback`, betterAuthCallbackRoutes)
  .notFound(notFound)
  .onError(onError);
