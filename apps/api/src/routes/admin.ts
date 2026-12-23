import {
  AdminAiReviewsQuery,
  AdminReportsQuery,
  AiCheck,
  AiReviewDecision,
  ResolveReportInput,
} from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { decideAiReview, getAiReview, listAiReviews } from '../server/admin/ai-reviews.ts';
import { getReport, listReports, resolveReport } from '../server/admin/reports.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import type { DetailContext } from '../server/catalog/listing-detail.ts';
import { announceHidden } from '../server/chat/fanout.ts';
import { withRequestContext, type Tx } from '../server/db/request-context.ts';
import { announceCheck, announceListing } from '../server/listings/announce.ts';
import { deliverBadges, quietly } from '../server/notify/delivery.ts';
import { parseJsonBody, parseQuery, resourceId } from '../server/http/validate.ts';
import { idempotencyKey, idempotently } from '../server/security/idempotency.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

/** One transaction of the signed-in admin. */
function asAdmin<T>(
  c: Context<AppEnv>,
  fn: (tx: Tx, ctx: DetailContext, adminId: string) => Promise<T>,
): Promise<T> {
  const auth = authOf(c);
  const ctx = { actor: actorOf(auth), publicApiUrl: c.get('config').PUBLIC_API_URL };
  return withRequestContext(c.get('services').prisma, ctx.actor, (tx) => fn(tx, ctx, auth.userId));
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
  });
