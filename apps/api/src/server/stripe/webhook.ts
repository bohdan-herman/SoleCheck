import Stripe from 'stripe';
import { z } from 'zod';
import { ConfigError } from '../../config.ts';

const WebhookSecret = z.string().regex(/^whsec_\S+$/);

/** The parts of an event we look at; its object is checked by whoever handles the type. */
const StripeEvent = z.object({
  id: z.string().min(1).max(255),
  type: z.string().max(100),
  livemode: z.boolean(),
  data: z.object({ object: z.unknown() }),
});
export type StripeEvent = z.infer<typeof StripeEvent>;

/**
 * The event, if Stripe has really sent it: the signature is of the bytes as
 * they came, so nothing is parsed before it is checked. Null for a missing,
 * wrong or old signature.
 */
export async function verifyEvent(
  body: string,
  signature: string | undefined,
  env: object,
): Promise<StripeEvent | null> {
  const secret = WebhookSecret.safeParse('STRIPE_WEBHOOK_SECRET' in env ? env.STRIPE_WEBHOOK_SECRET : null);
  if (!secret.success) throw new ConfigError('invalid runtime configuration: STRIPE_WEBHOOK_SECRET');
  if (signature === undefined) return null;
  try {
    const crypto = Stripe.createSubtleCryptoProvider();
    const event = await Stripe.webhooks.constructEventAsync(body, signature, secret.data, undefined, crypto);
    return StripeEvent.parse(event);
  } catch (error) {
    if (error instanceof Stripe.errors.StripeSignatureVerificationError) return null;
    throw error;
  }
}
