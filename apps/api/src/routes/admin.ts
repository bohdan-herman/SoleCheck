import {
  AdminAiReviewsQuery,
  AdminOrdersQuery,
  AdminPayoutsQuery,
  AdminReportsQuery,
  AdminUsersQuery,
  AiCheck,
  AiReviewDecision,
  CancelOrderInput,
  DecidePayoutInput,
  ProductInput,
  ProductPatch,
  ResolveReportInput,
  SetOrderStatusInput,
  SetUserRoleInput,
} from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { decideAiReview, getAiReview, listAiReviews } from '../server/admin/ai-reviews.ts';
import { getAnyOrder, listAllOrders, setOrderStatus } from '../server/admin/orders.ts';
import { decidePayout, getPayout, listPayouts, revealBankDetails } from '../server/admin/payouts.ts';
import {
  assertProduct,
  createProduct,
  listBrands,
  saveProductImage,
  updateProduct,
} from '../server/admin/products.ts';
import { getReport, listReports, resolveReport } from '../server/admin/reports.ts';
import { getUser, listUsers, setUserRole } from '../server/admin/users.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import type { DetailContext } from '../server/catalog/listing-detail.ts';
import { forgetFacets } from '../server/catalog/facets.ts';
import { announceHidden } from '../server/chat/fanout.ts';
import type { OrderReader } from '../server/checkout/orders.ts';
import { cancelOrder } from '../server/checkout/refund.ts';
import { withRequestContext, type Tx } from '../server/db/request-context.ts';
import { announceCheck, announceListing } from '../server/listings/announce.ts';
import { deliverBadges, quietly } from '../server/notify/delivery.ts';
import { parseJsonBody, parseQuery, resourceId } from '../server/http/validate.ts';
import { removeObjects } from '../server/media/storage.ts';
import { photoBodyLimit, readSinglePhoto } from '../server/media/upload.ts';
import { idempotencyKey, idempotently } from '../server/security/idempotency.ts';
import { apiRateLimit, uploadRateLimit } from '../server/security/rate-limit.ts';

/** One transaction of the signed-in admin. */
function asAdmin<T>(
  c: Context<AppEnv>,
  fn: (tx: Tx, ctx: DetailContext, adminId: string) => Promise<T>,
): Promise<T> {
  const auth = authOf(c);
  const ctx = { actor: actorOf(auth), publicApiUrl: c.get('config').PUBLIC_API_URL };
  return withRequestContext(c.get('services').prisma, ctx.actor, (tx) => fn(tx, ctx, auth.userId));
}

function readerOf(c: Context<AppEnv>): OrderReader {
  return { prisma: c.get('services').prisma, config: c.get('config'), actor: actorOf(authOf(c)) };
}

/** What an admin wants to do with an order. */
function orderRequestOf(c: Context<AppEnv>, orderId: string) {
  return { adminId: authOf(c).userId, key: idempotencyKey(c), orderId: resourceId(orderId) };
}

/** Everything under `/admin` (api.yaml tag `admin`): the role is read from the database with each request. */
export const adminRoutes = new Hono<AppEnv>()
  .use(requireAuth, apiRateLimit, requirePolicy('admin.access'))
  .get('/ai-reviews', async (c) => {
    const query = parseQuery(c, AdminAiReviewsQuery);
    return c.json(await asAdmin(c, (tx, ctx) => listAiReviews(tx, ctx, query)));
  })
  .get('/ai-reviews/:aiCheckId', async (c) => {
    const aiCheckId = resourceId(c.req.param('aiCheckId'));
    return c.json(await asAdmin(c, (tx, ctx) => getAiReview(tx, ctx, aiCheckId)));
  })
  .post('/ai-reviews/:aiCheckId/decision', async (c) => {
    const aiCheckId = resourceId(c.req.param('aiCheckId'));
    const key = idempotencyKey(c);
    const decision = await parseJsonBody(c, AiReviewDecision);
    const route = 'POST /admin/ai-reviews/{aiCheckId}/decision';
    const { check, isNew } = await asAdmin(c, async (tx, _ctx, userId) => {
      let isNew = false;
      const check = await idempotently(
        tx,
        { userId, key, route, input: { aiCheckId, ...decision } },
        AiCheck,
        () => {
          isNew = true;
          return decideAiReview(tx, userId, aiCheckId, decision);
        },
      );
      return { check, isNew };
    });
    const services = c.get('services');
    if (isNew) {
      services.defer(announceCheck(services.delivery, aiCheckId));
      services.defer(announceListing(services.delivery, check.listingId));
    }
    return c.json(check);
  })
  .get('/reports', async (c) => {
    const query = parseQuery(c, AdminReportsQuery, ['status']);
    return c.json(
      await asAdmin(c, (tx, { publicApiUrl }, adminId) => listReports(tx, { adminId, publicApiUrl }, query)),
    );
  })
  .get('/reports/:reportId', async (c) => {
    const id = resourceId(c.req.param('reportId'));
    return c.json(
      await asAdmin(c, (tx, { publicApiUrl }, adminId) => getReport(tx, { adminId, publicApiUrl }, id)),
    );
  })
  .post('/reports/:reportId/resolve', async (c) => {
    const id = resourceId(c.req.param('reportId'));
    const input = await parseJsonBody(c, ResolveReportInput);
    const { userId } = authOf(c);
    const { report, hidden } = await asAdmin(c, (tx, { publicApiUrl }) =>
      resolveReport(tx, { adminId: userId, publicApiUrl }, id, input),
    );
    const services = c.get('services');
    if (hidden) services.defer(announceHidden(services.delivery, hidden));
    services.defer(quietly('badges', () => deliverBadges(services.delivery, userId)));
    return c.json(report);
  })
  .get('/orders', async (c) =>
    c.json(await listAllOrders(readerOf(c), parseQuery(c, AdminOrdersQuery, ['status']))),
  )
  .get('/orders/:orderId', async (c) =>
    c.json(await getAnyOrder(readerOf(c), resourceId(c.req.param('orderId')))),
  )
  .post('/orders/:orderId/status', async (c) => {
    const request = orderRequestOf(c, c.req.param('orderId'));
    const input = await parseJsonBody(c, SetOrderStatusInput);
    return c.json(await setOrderStatus(c.get('services').orders(c.get('config')), request, input));
  })
  .post('/orders/:orderId/cancel', async (c) => {
    const request = orderRequestOf(c, c.req.param('orderId'));
    const input = await parseJsonBody(c, CancelOrderInput);
    return c.json(await cancelOrder(c.get('services').orders(c.get('config')), request, input));
  })
  .get('/payouts', async (c) => {
    const query = parseQuery(c, AdminPayoutsQuery, ['status']);
    return c.json(await asAdmin(c, (tx) => listPayouts(tx, query)));
  })
  .get('/payouts/:payoutId', async (c) => {
    const payoutId = resourceId(c.req.param('payoutId'));
    return c.json(await asAdmin(c, (tx) => getPayout(tx, payoutId)));
  })
  .get('/payouts/:payoutId/bank-details', async (c) => {
    const payoutId = resourceId(c.req.param('payoutId'));
    const vault = c.get('services').ibanVault;
    return c.json(
      await asAdmin(c, (tx, _ctx, adminId) => revealBankDetails(tx, vault, { adminId, payoutId })),
    );
  })
  .post('/payouts/:payoutId/decision', async (c) => {
    const { userId: adminId } = authOf(c);
    const request = { adminId, key: idempotencyKey(c), payoutId: resourceId(c.req.param('payoutId')) };
    const input = await parseJsonBody(c, DecidePayoutInput);
    const services = c.get('services');
    const payout = await decidePayout(services.payouts(c.get('config')), request, input);
    services.defer(quietly('badges', () => deliverBadges(services.delivery, adminId)));
    return c.json(payout);
  })
  .get('/users', async (c) => {
    const query = parseQuery(c, AdminUsersQuery);
    return c.json(await asAdmin(c, (tx) => listUsers(tx, query)));
  })
  .get('/users/:userId', async (c) => {
    const userId = resourceId(c.req.param('userId'));
    return c.json(await asAdmin(c, (tx) => getUser(tx, userId)));
  })
  .put('/users/:userId/role', async (c) => {
    const userId = resourceId(c.req.param('userId'));
    const { role } = await parseJsonBody(c, SetUserRoleInput);
    const services = c.get('services');
    const { user, isChanged } = await setUserRole(services.prisma, {
      adminId: authOf(c).userId,
      userId,
      role,
    });
    // The queues of the administration appear on the user's open devices, or disappear from them.
    if (isChanged) services.defer(quietly('badges', () => deliverBadges(services.delivery, userId)));
    return c.json(user);
  })
  .get('/brands', async (c) => c.json(await asAdmin(c, (tx) => listBrands(tx))))
  .post('/products', async (c) => {
    const input = await parseJsonBody(c, ProductInput);
    const product = await asAdmin(c, (tx, { publicApiUrl }, adminId) =>
      createProduct(tx, { adminId, publicApiUrl }, input),
    );
    const services = c.get('services');
    await forgetFacets(c.env.CACHE);
    services.defer(quietly('badges', () => deliverBadges(services.delivery, authOf(c).userId)));
    return c.json(product, 201);
  })
  .patch('/products/:productId', async (c) => {
    const productId = resourceId(c.req.param('productId'));
    const patch = await parseJsonBody(c, ProductPatch);
    const product = await asAdmin(c, (tx, { publicApiUrl }, adminId) =>
      updateProduct(tx, { adminId, publicApiUrl }, productId, patch),
    );
    await forgetFacets(c.env.CACHE);
    return c.json(product);
  })
  .put(
    '/products/:productId/image',
    uploadRateLimit,
    // Before megabytes of a body are read: is there such a model at all?
    async (c, next) => {
      const productId = resourceId(c.req.param('productId'));
      await asAdmin(c, (tx) => assertProduct(tx, productId));
      await next();
    },
    photoBodyLimit,
    async (c) => {
      const productId = resourceId(c.req.param('productId'));
      const image = await readSinglePhoto(c.req.raw);
      const auth = authOf(c);
      const { product, replacedKey } = await saveProductImage(
        { prisma: c.get('services').prisma, bucket: c.env.MEDIA, actor: actorOf(auth) },
        { adminId: auth.userId, publicApiUrl: c.get('config').PUBLIC_API_URL },
        productId,
        image,
      );
      if (replacedKey !== null) c.get('services').defer(removeObjects(c.env.MEDIA, [replacedKey]));
      return c.json(product);
    },
  );
