import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../../env.ts';
import { authOf } from '../auth/context.ts';
import { clientIp } from './client-ip.ts';
import { errorResponse } from './errors.ts';

/** Every Workers Rate Limiting binding of this Worker counts per 60 s (wrangler.jsonc). */
export const RATE_LIMIT_PERIOD_SECONDS = 60;

export type LimiterName = 'RL_AUTH' | 'RL_API' | 'RL_UPLOAD' | 'RL_MSG' | 'RL_AI_SUBMIT' | 'RL_CHECKOUT';

/**
 * 429 `rate_limited` with `Retry-After` once the binding's budget for the key
 * is spent (architecture.md § 13.3). The key is namespaced per limiter so the
 * same IP or user does not share budgets between them.
 */
export function rateLimit(name: LimiterName, key: (c: Context<AppEnv>) => string) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const { success } = await c.env[name].limit({ key: `${name}:${key(c)}` });
    if (!success) {
      c.header('Retry-After', String(RATE_LIMIT_PERIOD_SECONDS));
      return errorResponse(c, 429, 'rate_limited');
    }
    await next();
    return undefined;
  });
}

/** Sign-in, registration, codes and the Google exchange: per client IP. */
export const authRateLimit = rateLimit('RL_AUTH', (c) => clientIp(c));

/** Everything without a stricter limit: per user, or per IP where nobody is signed in. */
export const apiRateLimit = rateLimit('RL_API', (c) => c.get('auth')?.userId ?? clientIp(c));

/** Photos have a budget of their own: one screen of the catalogue loads a dozen, and must not use up the API's. */
export const mediaRateLimit = rateLimit('RL_API', (c) => `media:${c.get('auth')?.userId ?? clientIp(c)}`);

/** Uploading photos: behind `requireAuth`, per user (architecture.md § 13.3). */
export const uploadRateLimit = rateLimit('RL_UPLOAD', (c) => authOf(c).userId);

/** Sending chat messages: against spam, per user (architecture.md § 11.2). */
export const messageRateLimit = rateLimit('RL_MSG', (c) => authOf(c).userId);

/** Every check costs money: a burst stops here, the hourly and daily budgets are in the database (§ 13.3). */
export const aiSubmitRateLimit = rateLimit('RL_AI_SUBMIT', (c) => authOf(c).userId);

/** Every checkout reserves pairs and asks Stripe for a payment (architecture.md § 13.3). */
export const checkoutRateLimit = rateLimit('RL_CHECKOUT', (c) => authOf(c).userId);
