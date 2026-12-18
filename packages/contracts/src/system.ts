import { z } from 'zod';
import { ShippingMethod } from './common.ts';

/** `GET /health` (operationId `health`): liveness, no database. */
export const HealthResponse = z.object({
  status: z.literal('ok'),
  env: z.enum(['development', 'preview', 'production']),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

/** `GET /config` (operationId `getPublicConfig`): business configuration the app shows. */
export const PublicConfig = z.object({
  shippingFeeCzk: z.number().int(),
  reservationMinutes: z.number().int(),
  payoutMinCzk: z.number().int(),
  autoDeliveryDays: z.number().int(),
  aiReviewThresholdPct: z.number(),
  shippingMethods: z.array(ShippingMethod),
  termsVersion: z.string(),
  /** Prefix of the publishable key the server expects (`pk_test`), to catch a misconfigured app build. */
  stripePublishableKeyHint: z.string(),
});
export type PublicConfig = z.infer<typeof PublicConfig>;
