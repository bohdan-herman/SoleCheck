import { z } from 'zod';

/**
 * Non-secret runtime configuration from `wrangler.jsonc` vars, validated at the
 * boundary (architecture.md § 14.1). Secrets are read and validated by the
 * modules that use them, as they arrive (M1+), so a broken secret never takes
 * down unrelated routes such as `/health`. The one exception is a live key of
 * Stripe.
 */
const wholeNumber = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const RuntimeConfig = z.object({
  APP_ENV: z.enum(['development', 'preview', 'production']),
  /** Origin of this Worker as clients reach it; media URLs in responses start with it. */
  PUBLIC_API_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, '')),
  AI_REVIEW_THRESHOLD_PCT: z.coerce.number().min(0).max(100),
  SHIPPING_FEE_CZK: wholeNumber(0, 10_000),
  RESERVATION_MINUTES: wholeNumber(1, 120),
  PLATFORM_FEE_BPS: wholeNumber(0, 10_000),
  WALLET_HOLD_DAYS: wholeNumber(0, 90),
  AUTO_DELIVERY_DAYS: wholeNumber(1, 90),
  PAYOUT_MIN_CZK: wholeNumber(1, 1_000_000),
});
export type RuntimeConfig = z.infer<typeof RuntimeConfig>;

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  /** The last setting named in the message: our own words, so it may be logged, and without it nobody knows what to repair. */
  readonly code = /\w+$/.exec(this.message)?.[0];
}

/** A Stripe key that moves real money. */
const LIVE_KEY = /^[rs]k_live/;

function hasLiveKey(env: object): boolean {
  return 'STRIPE_SECRET_KEY' in env && LIVE_KEY.test(String(env.STRIPE_SECRET_KEY).trim());
}

/** Takes the raw Worker env and returns only the validated settings. */
export function readConfig(env: object): RuntimeConfig {
  // The project runs in test mode everywhere (architecture.md § 7.2): with a live key nothing runs at all.
  if (hasLiveKey(env)) throw new ConfigError('invalid runtime configuration: STRIPE_SECRET_KEY');
  const parsed = RuntimeConfig.safeParse(env);
  if (!parsed.success) {
    // Only the names of the broken keys, never their values.
    const keys = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))].join(', ');
    throw new ConfigError(`invalid runtime configuration: ${keys}`);
  }
  return parsed.data;
}
