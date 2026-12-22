import { SEARCH_LISTINGS_LISTS, SearchListingsQuery } from '@solecheck/contracts';
import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { optionalAuth, visitorOf } from '../server/auth/context.ts';
import { getListingDetail } from '../server/catalog/listing-detail.ts';
import { searchListings } from '../server/catalog/search-listings.ts';
import { withRequestContext } from '../server/db/request-context.ts';
import { parseQuery, resourceId } from '../server/http/validate.ts';
import { CATALOG_CACHE_CONTROL } from '../server/security/headers.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

/** Listings as buyers see them (api.yaml tag `catalog`), open without signing in (D2-11). */
export const listingRoutes = new Hono<AppEnv>()
  // Signing in changes nothing in the results, only whose rate limit counts.
  .get('/', optionalAuth, apiRateLimit, async (c) => {
    const query = parseQuery(c, SearchListingsQuery, SEARCH_LISTINGS_LISTS);
    c.header('Cache-Control', CATALOG_CACHE_CONTROL);
    // Anonymous on purpose: RLS then hides unpublished listings even from their seller and admins.
    return c.json(
      await withRequestContext(c.get('services').prisma, { kind: 'anonymous' }, (tx) =>
        searchListings(tx, c.get('config').PUBLIC_API_URL, query),
      ),
    );
  })
  .get('/:listingId', optionalAuth, apiRateLimit, async (c) => {
    const listingId = resourceId(c.req.param('listingId'));
    const { actor } = visitorOf(c);
    const ctx = { actor, publicApiUrl: c.get('config').PUBLIC_API_URL };
    const listing = await withRequestContext(c.get('services').prisma, actor, (tx) =>
      getListingDetail(tx, ctx, listingId),
    );
    // An unpublished listing keeps the default no-store.
    if (['active', 'sold'].includes(listing.status)) {
      c.header('Cache-Control', CATALOG_CACHE_CONTROL);
    }
    return c.json(listing);
  });
