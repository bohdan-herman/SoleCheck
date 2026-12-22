import { ListProductsQuery } from '@solecheck/contracts';
import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { optionalAuth, visitorOf } from '../server/auth/context.ts';
import { getFacets } from '../server/catalog/facets.ts';
import { getProduct, listProducts } from '../server/catalog/products.ts';
import { withRequestContext } from '../server/db/request-context.ts';
import { parseQuery, resourceId } from '../server/http/validate.ts';
import { CATALOG_CACHE_CONTROL } from '../server/security/headers.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

/**
 * The public catalogue (api.yaml tag `catalog`), open without signing in
 * (D2-11). A token only widens what an admin sees.
 */
export const catalogRoutes = new Hono<AppEnv>()
  .use('/products/*', optionalAuth, apiRateLimit)
  .use('/catalog/*', apiRateLimit)
  .get('/products', async (c) => {
    const query = parseQuery(c, ListProductsQuery, ['brand']);
    const { actor, isAdmin } = visitorOf(c);
    const ctx = { isAdmin, publicApiUrl: c.get('config').PUBLIC_API_URL };
    c.header('Cache-Control', CATALOG_CACHE_CONTROL);
    return c.json(
      await withRequestContext(c.get('services').prisma, actor, (tx) => listProducts(tx, ctx, query)),
    );
  })
  .get('/products/:productId', async (c) => {
    const productId = resourceId(c.req.param('productId'));
    const { actor, isAdmin } = visitorOf(c);
    const ctx = { isAdmin, publicApiUrl: c.get('config').PUBLIC_API_URL };
    c.header('Cache-Control', CATALOG_CACHE_CONTROL);
    return c.json(
      await withRequestContext(c.get('services').prisma, actor, (tx) => getProduct(tx, ctx, productId)),
    );
  })
  .get('/catalog/facets', async (c) => {
    c.header('Cache-Control', CATALOG_CACHE_CONTROL);
    return c.json(
      await getFacets(c.get('services').prisma, c.env.CACHE, (promise) => {
        c.executionCtx.waitUntil(promise);
      }),
    );
  });
