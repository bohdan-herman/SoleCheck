import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { errorFields } from '../server/security/error-code.ts';
import { log } from '../server/security/log.ts';
import { handleEvent } from '../server/stripe/handlers.ts';
import { verifyEvent } from '../server/stripe/webhook.ts';

/**
 * Called by Stripe, not by the app: the signature stands in for a session.
 * Answers have no body: whoever gets it wrong learns nothing, and Stripe only
 * reads the status. No rate limit: a refused event would only come again, and
 * nothing is done before the signature has been checked.
 */
export const webhookRoutes = new Hono<AppEnv>().post('/stripe', async (c) => {
  const event = await verifyEvent(await c.req.text(), c.req.header('stripe-signature'), c.env);
  if (!event) return c.body(null, 400);
  try {
    await handleEvent(c.get('services').payments, event);
    return c.body(null, 200);
  } catch (error) {
    log('error', {
      event: 'stripe_event_failed',
      eventType: event.type,
      ...errorFields(error),
    });
    return c.body(null, 500);
  }
});
