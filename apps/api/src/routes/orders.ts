import { ListOrdersQuery, ShipOrderInput } from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import { confirmOwnDelivery, shipOwnOrder } from '../server/checkout/fulfil.ts';
import { getOrder, listOrders, type OrderReader } from '../server/checkout/orders.ts';
import { parseJsonBody, parseQuery, resourceId } from '../server/http/validate.ts';
import { idempotencyKey } from '../server/security/idempotency.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

function readerOf(c: Context<AppEnv>): OrderReader {
  return { prisma: c.get('services').prisma, config: c.get('config'), actor: actorOf(authOf(c)) };
}

function requestOf(c: Context<AppEnv>, orderId: string) {
  return { userId: authOf(c).userId, key: idempotencyKey(c), orderId: resourceId(orderId) };
}

/** Orders for their two sides (api.yaml tag `orders`); an admin has `/admin/orders`. */
export const orderRoutes = new Hono<AppEnv>()
  .use(requireAuth, apiRateLimit, requirePolicy('order.manage'))
  .get('/', async (c) => c.json(await listOrders(readerOf(c), parseQuery(c, ListOrdersQuery, ['status']))))
  .get('/:orderId', async (c) => c.json(await getOrder(readerOf(c), resourceId(c.req.param('orderId')))))
  .post('/:orderId/ship', async (c) => {
    const request = requestOf(c, c.req.param('orderId'));
    const input = await parseJsonBody(c, ShipOrderInput, { optional: true });
    return c.json(await shipOwnOrder(c.get('services').orders(c.get('config')), request, input));
  })
  .post('/:orderId/confirm-delivery', async (c) => {
    const request = requestOf(c, c.req.param('orderId'));
    return c.json(await confirmOwnDelivery(c.get('services').orders(c.get('config')), request));
  });
