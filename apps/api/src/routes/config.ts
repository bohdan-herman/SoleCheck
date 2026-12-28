import { ShippingMethod, type PublicConfig } from '@solecheck/contracts';
import { TERMS_VERSION } from '@solecheck/domain';
import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

/** Stripe runs in test mode in every environment until the customer decides otherwise (§ 7.2). */
const STRIPE_PUBLISHABLE_KEY_HINT = 'pk_test';

/** `GET /api/v1/config` (operationId `getPublicConfig`). */
export const configRoutes = new Hono<AppEnv>().get('/', apiRateLimit, (c) => {
  const config = c.get('config');
  const body: PublicConfig = {
    shippingFeeCzk: config.SHIPPING_FEE_CZK,
    reservationMinutes: config.RESERVATION_MINUTES,
    payoutMinCzk: config.PAYOUT_MIN_CZK,
    autoDeliveryDays: config.AUTO_DELIVERY_DAYS,
    aiReviewThresholdPct: config.AI_REVIEW_THRESHOLD_PCT,
    shippingMethods: ShippingMethod.options,
    termsVersion: TERMS_VERSION,
    stripePublishableKeyHint: STRIPE_PUBLISHABLE_KEY_HINT,
  };
  return c.json(body);
});
