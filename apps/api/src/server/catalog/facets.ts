import { Facets } from '@solecheck/contracts';
import { z } from 'zod';
import type { AppPrismaClient } from '../db/client.ts';
import { withRequestContext, type Tx } from '../db/request-context.ts';
import { log } from '../security/log.ts';

const CACHE_KEY = 'facets:v1';
/** plan.md M2.2; 60 s is also the shortest lifetime KV accepts. */
export const FACETS_TTL_SECONDS = 60;

const FacetsRow = z.tuple([z.object({ facets: Facets })]);

async function computeFacets(tx: Tx): Promise<Facets> {
  const rows = await tx.$queryRaw`
    with active as materialized (
      select l.price_czk, l.size_eu, p.brand, p.primary_color, extract(year from p.release_date)::int as year
      from public.listings l join public.products p on p.id = l.product_id
      where l.status = 'active'
    )
    select json_build_object(
      'brands', (select coalesce(json_agg(json_build_object('brand', b.brand, 'count', b.n) order by b.n desc, b.brand), '[]')
                 from (select brand, count(*) as n from active group by brand) b),
      'colors', (select coalesce(json_agg(json_build_object('color', c.primary_color, 'count', c.n)
                                          order by c.n desc, c.primary_color), '[]')
                 from (select primary_color, count(*) as n from active group by primary_color) c),
      'price', (select json_build_object('min', coalesce(min(price_czk), 0), 'max', coalesce(max(price_czk), 0)) from active),
      'sizesEu', (select coalesce(json_agg(s.size_eu order by s.size_eu), '[]') from (select distinct size_eu from active) s),
      'releaseYears', (select json_build_object('min', min(year), 'max', max(year)) from active),
      'totalActive', (select count(*) from active)
    ) as facets`;
  return FacetsRow.parse(rows)[0].facets;
}

/** A cached value from KV, or null; the cache may be down or hold an older shape, the filter must work anyway. */
async function readCache(cache: KVNamespace): Promise<Facets | null> {
  try {
    const cached = Facets.safeParse(await cache.get(CACHE_KEY, 'json'));
    return cached.success ? cached.data : null;
  } catch {
    log('warn', { event: 'cache_read_failed', reason: CACHE_KEY });
    return null;
  }
}

/**
 * `GET /catalog/facets`, cached for everyone. Always computed as an anonymous
 * caller: what an admin or a seller sees extra must never enter the shared value.
 */
export async function getFacets(
  prisma: AppPrismaClient,
  cache: KVNamespace,
  waitUntil: (promise: Promise<unknown>) => void,
): Promise<Facets> {
  const cached = await readCache(cache);
  if (cached) return cached;
  const facets = await withRequestContext(prisma, { kind: 'anonymous' }, computeFacets);
  waitUntil(
    cache.put(CACHE_KEY, JSON.stringify(facets), { expirationTtl: FACETS_TTL_SECONDS }).catch(() => {
      log('warn', { event: 'cache_write_failed', reason: CACHE_KEY });
    }),
  );
  return facets;
}

/** After the commit of a change to a model. Without it the filter offers the old brand or colour for up to the TTL. */
export async function forgetFacets(cache: KVNamespace): Promise<void> {
  try {
    await cache.delete(CACHE_KEY);
  } catch {
    log('error', { event: 'cache_delete_failed', reason: CACHE_KEY });
  }
}
