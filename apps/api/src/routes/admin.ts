import { AdminAiReviewsQuery, AiCheck, AiReviewDecision } from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { decideAiReview, getAiReview, listAiReviews } from '../server/admin/ai-reviews.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import type { DetailContext } from '../server/catalog/listing-detail.ts';
import { withRequestContext, type Tx } from '../server/db/request-context.ts';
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
    // TODO(M4): UserHub.notify(seller, ai_check.updated) and the push message; until then P5 polls.
    return c.json(
      await asAdmin(c, (tx, _ctx, userId) =>
        idempotently(tx, { userId, key, route, input: { aiCheckId, ...decision } }, AiCheck, () =>
          decideAiReview(tx, userId, aiCheckId, decision),
        ),
      ),
    );
  });
