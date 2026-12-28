import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import { readConfig } from './config.ts';
import type { AppEnv } from './env.ts';
import { adminRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { betterAuthCallbackRoutes } from './routes/better-auth.ts';
import { catalogRoutes } from './routes/catalog.ts';
import { conversationRoutes, messageRoutes } from './routes/chat.ts';
import { checkoutRoutes } from './routes/checkout.ts';
import { configRoutes } from './routes/config.ts';
import { healthRoutes } from './routes/health.ts';
import { listingRoutes } from './routes/listings.ts';
import { listingPhotoRoutes } from './routes/listings-photos.ts';
import { meRoutes } from './routes/me.ts';
import { mediaRoutes } from './routes/media.ts';
import { orderRoutes } from './routes/orders.ts';
import { realtimeRoutes } from './routes/realtime.ts';
import { paymentRoutes } from './routes/payments.ts';
import { walletRoutes } from './routes/wallet.ts';
import { webhookRoutes } from './routes/webhooks.ts';
import { API_BASE_PATH } from './server/http/paths.ts';
import { errorResponse, notFound, onError } from './server/security/errors.ts';
import { securityHeaders } from './server/security/headers.ts';
import { requestLogger } from './server/security/log.ts';
import { requestId } from './server/security/request-id.ts';
import { RequestServices } from './server/services.ts';
import { BETTER_AUTH_BASE_PATH } from './server/auth/better-auth.ts';

/** JSON request bodies are small (architecture.md § 13.4). */
export const MAX_JSON_BODY_BYTES = 64 * 1024;

/** Routes whose bodies are photos: each has its own limit (§ 12), applied once it knows the caller. */
const PHOTO_UPLOADS: Readonly<Record<string, RegExp>> = {
  PUT: /^\/api\/v1\/(?:listings\/[^/]+\/photos\/[^/]+|admin\/products\/[^/]+\/image)$/,
  POST: /^\/api\/v1\/conversations\/[^/]+\/images$/,
};

const jsonBodyLimit = bodyLimit({
  maxSize: MAX_JSON_BODY_BYTES,
  onError: (c) => errorResponse(c, 413, 'payload_too_large'),
});

/** An event of Stripe has a whole object in it; a refused one would come back for days. */
export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
const WEBHOOKS_PATH = `${API_BASE_PATH}/webhooks`;
const webhookBodyLimit = bodyLimit({
  maxSize: MAX_WEBHOOK_BODY_BYTES,
  onError: (c) => errorResponse(c, 413, 'payload_too_large'),
});

const requestBodyLimit = createMiddleware<AppEnv>((c, next) => {
  if (PHOTO_UPLOADS[c.req.method]?.test(c.req.path)) return next();
  return c.req.path.startsWith(`${WEBHOOKS_PATH}/`) ? webhookBodyLimit(c, next) : jsonBodyLimit(c, next);
});

export const app = new Hono<AppEnv>()
  .use(requestId, requestLogger, securityHeaders)
  .use('/api/*', requestBodyLimit)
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
  .route(`${API_BASE_PATH}/listings`, listingPhotoRoutes)
  .route(`${API_BASE_PATH}/media`, mediaRoutes)
  .route(`${API_BASE_PATH}/conversations`, conversationRoutes)
  .route(`${API_BASE_PATH}/messages`, messageRoutes)
  .route(`${API_BASE_PATH}/checkout`, checkoutRoutes)
  .route(`${API_BASE_PATH}/realtime`, realtimeRoutes)
  .route(`${API_BASE_PATH}/payments`, paymentRoutes)
  .route(`${API_BASE_PATH}/orders`, orderRoutes)
  .route(`${API_BASE_PATH}/wallet`, walletRoutes)
  .route(WEBHOOKS_PATH, webhookRoutes)
  .route(`${API_BASE_PATH}/admin`, adminRoutes)
  .route(`${BETTER_AUTH_BASE_PATH}/callback`, betterAuthCallbackRoutes)
  .notFound(notFound)
  .onError(onError);
