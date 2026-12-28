import { DeleteMeInput, MyListingsQuery, PushTokenInput, UpdateMeInput } from '@solecheck/contracts';
import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { deleteAccount } from '../server/auth/delete-account.ts';
import { getMe, updateMe } from '../server/auth/me.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import { withRequestContext } from '../server/db/request-context.ts';
import { parseJsonBody, parseQuery } from '../server/http/validate.ts';
import { getBadges } from '../server/notify/badges.ts';
import { registerPushToken } from '../server/notify/push-tokens.ts';
import { listMyListings } from '../server/listings/mine.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

/**
 * `/api/v1/me` (api.yaml tag `me`). There is no user id in the path: the row
 * is always the caller's, read and written under their RLS context.
 */
export const meRoutes = new Hono<AppEnv>()
  .use(requireAuth, apiRateLimit)
  .get('/', requirePolicy('me.read'), async (c) => {
    const ctx = authOf(c);
    return c.json(
      await withRequestContext(c.get('services').prisma, actorOf(ctx), (tx) => getMe(tx, ctx.userId)),
    );
  })
  .patch('/', requirePolicy('me.update'), async (c) => {
    const ctx = authOf(c);
    const input = await parseJsonBody(c, UpdateMeInput);
    return c.json(
      await withRequestContext(c.get('services').prisma, actorOf(ctx), (tx) =>
        updateMe(tx, ctx.userId, input),
      ),
    );
  })
  .delete('/', requirePolicy('me.delete'), async (c) => {
    const input = await parseJsonBody(c, DeleteMeInput, { optional: true });
    const media = { bucket: c.env.MEDIA, cache: c.env.CACHE };
    await deleteAccount(c.get('services'), media, authOf(c), input);
    return c.body(null, 204);
  })
  .get('/badges', requirePolicy('me.read'), async (c) => {
    const ctx = authOf(c);
    return c.json(
      await withRequestContext(c.get('services').prisma, actorOf(ctx), (tx) =>
        getBadges(tx, ctx.userId, ctx.role),
      ),
    );
  })
  .post('/push-tokens', requirePolicy('me.update'), async (c) => {
    const input = await parseJsonBody(c, PushTokenInput);
    await registerPushToken(c.get('services').prisma, authOf(c).userId, input);
    return c.body(null, 204);
  })
  .get('/listings', requirePolicy('listing.manage'), async (c) => {
    const ctx = authOf(c);
    const query = parseQuery(c, MyListingsQuery, ['status']);
    return c.json(
      await withRequestContext(c.get('services').prisma, actorOf(ctx), (tx) =>
        listMyListings(tx, c.get('config').PUBLIC_API_URL, ctx.userId, query),
      ),
    );
  });
