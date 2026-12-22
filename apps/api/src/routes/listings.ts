import { ListingInput, ListingPatch, SEARCH_LISTINGS_LISTS, SearchListingsQuery } from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { actorOf, authOf, optionalAuth, requireAuth, visitorOf } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import { getListingDetail, type DetailContext } from '../server/catalog/listing-detail.ts';
import { searchListings } from '../server/catalog/search-listings.ts';
import { withRequestContext, type Tx } from '../server/db/request-context.ts';
import { ifMatchVersion, parseJsonBody, parseQuery, resourceId } from '../server/http/validate.ts';
import { createListing } from '../server/listings/create.ts';
import { deleteListing } from '../server/listings/delete.ts';
import { updateListing } from '../server/listings/update.ts';
import { removeListingObjects } from '../server/media/storage.ts';
import { CATALOG_CACHE_CONTROL } from '../server/security/headers.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';

/** One transaction of the signed-in seller, with what the services need to know about them. */
function asSeller<T>(
  c: Context<AppEnv>,
  fn: (tx: Tx, ctx: DetailContext, sellerId: string) => Promise<T>,
): Promise<T> {
  const auth = authOf(c);
  const ctx = { actor: actorOf(auth), publicApiUrl: c.get('config').PUBLIC_API_URL };
  return withRequestContext(c.get('services').prisma, ctx.actor, (tx) => fn(tx, ctx, auth.userId));
}

/** Listings as buyers see them (api.yaml tag `catalog`), open without signing in (D2-11). */
const catalogListingRoutes = new Hono<AppEnv>()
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

/** What a seller does with their own listings (api.yaml tag `selling`). */
const sellingRoutes = new Hono<AppEnv>()
  .post('/', requireAuth, apiRateLimit, requirePolicy('listing.create'), async (c) => {
    const input = await parseJsonBody(c, ListingInput);
    return c.json(await asSeller(c, (tx, ctx, sellerId) => createListing(tx, ctx, sellerId, input)), 201);
  })
  .patch('/:listingId', requireAuth, apiRateLimit, requirePolicy('listing.manage'), async (c) => {
    const listingId = resourceId(c.req.param('listingId'));
    const expectedVersion = ifMatchVersion(c);
    const patch = await parseJsonBody(c, ListingPatch);
    return c.json(
      await asSeller(c, (tx, ctx, sellerId) =>
        updateListing(tx, ctx, sellerId, listingId, { patch, expectedVersion }),
      ),
    );
  })
  .delete('/:listingId', requireAuth, apiRateLimit, requirePolicy('listing.manage'), async (c) => {
    const listingId = resourceId(c.req.param('listingId'));
    await asSeller(c, (tx, _ctx, sellerId) => deleteListing(tx, sellerId, listingId));
    c.executionCtx.waitUntil(removeListingObjects(c.env.MEDIA, listingId));
    return c.body(null, 204);
  });

export const listingRoutes = new Hono<AppEnv>().route('/', catalogListingRoutes).route('/', sellingRoutes);
