import { GetPaymentQuery } from '@solecheck/contracts';
import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import { cancelOwnPayment, getPayment } from '../server/checkout/payments.ts';
import { parseQuery, resourceId } from '../server/http/validate.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

/** The buyer's own payment after checkout (api.yaml tag `checkout`). */
export const paymentRoutes = new Hono<AppEnv>()
  .use(requireAuth, apiRateLimit, requirePolicy('payment.manage'))
  .get('/:paymentId', async (c) => {
    const services = c.get('services');
    const id = resourceId(c.req.param('paymentId'));
    const query = parseQuery(c, GetPaymentQuery);
    return c.json(
      await getPayment(services.prisma, () => services.payments, actorOf(authOf(c)), { id, ...query }),
    );
  })
  .post('/:paymentId/cancel', async (c) => {
    const id = resourceId(c.req.param('paymentId'));
    return c.json(await cancelOwnPayment(c.get('services').payments, actorOf(authOf(c)), id));
  });
