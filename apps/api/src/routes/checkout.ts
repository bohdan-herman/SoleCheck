import { CheckoutInput, QuoteInput } from '@solecheck/contracts';
import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { authOf, optionalAuth, requireAuth, visitorOf } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import { readCart, toQuote } from '../server/checkout/cart.ts';
import { createCheckout } from '../server/checkout/create.ts';
import { withRequestContext } from '../server/db/request-context.ts';
import { parseJsonBody } from '../server/http/validate.ts';
import { idempotencyKey } from '../server/security/idempotency.ts';
import { apiRateLimit, checkoutRateLimit } from '../server/security/rate-limit.ts';

/** From the cart to a payment (api.yaml tag `checkout`). */
export const checkoutRoutes = new Hono<AppEnv>()
  // Guests have a cart as well (design.md N3); a signed-in buyer also learns which pairs are their own.
  .post('/quote', optionalAuth, apiRateLimit, async (c) => {
    const { listingIds } = await parseJsonBody(c, QuoteInput);
    const { SHIPPING_FEE_CZK: shippingFeeCzk, PUBLIC_API_URL } = c.get('config');
    const buyerId = c.get('auth')?.userId ?? null;
    return c.json(
      await withRequestContext(c.get('services').prisma, visitorOf(c).actor, async (tx) =>
        toQuote(tx, await readCart(tx, listingIds, { buyerId, shippingFeeCzk }), PUBLIC_API_URL),
      ),
    );
  })
  .post('/', requireAuth, checkoutRateLimit, requirePolicy('checkout.create'), async (c) => {
    const key = idempotencyKey(c);
    const input = await parseJsonBody(c, CheckoutInput);
    const services = c.get('services');
    const { prisma, stripe } = services;
    const deps = {
      prisma,
      stripe,
      config: c.get('config'),
      defer: (work: Promise<unknown>) => {
        services.defer(work);
      },
    };
    return c.json(await createCheckout(deps, { buyerId: authOf(c).userId, key, input }), 201);
  });
