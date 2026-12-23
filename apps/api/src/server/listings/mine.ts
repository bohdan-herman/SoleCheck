import {
  AiCheckStatus,
  ListingCondition,
  ListingStatus,
  type MyListingsPage,
  type MyListingsQuery,
  type MyListingSummary,
} from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from '../catalog/cursor.ts';
import { whereAll } from '../catalog/sql.ts';
import type { Tx } from '../db/request-context.ts';
import { mediaUrl } from '../media/keys.ts';

/** Microseconds matter: two drafts created in one millisecond must not swallow each other. */
const Timestamp = z.string().regex(/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const Position = z.object({ key: Timestamp.pipe(z.iso.datetime()), id: z.uuid() });

const Row = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  brand: z.string(),
  model: z.string(),
  colorway: z.string(),
  sizeEu: z.number().nullable(),
  condition: ListingCondition.nullable(),
  priceCzk: z.number().int().nullable(),
  status: ListingStatus,
  isReserved: z.boolean(),
  thumbKey: z.string().nullable(),
  aiConditionScore: z.number().int().nullable(),
  aiAuthenticityPct: z.number().nullable(),
  aiCheckStatus: AiCheckStatus.nullable(),
  photosCount: z.number().int(),
  publishedAt: z.date().nullable(),
  createdAt: z.date(),
  sortKey: z.string(),
});

/** Numbers belong to a published result; in any other status the seller sees none (D2-10). */
const WITH_RESULT: ReadonlySet<ListingStatus> = new Set(['active', 'sold', 'withdrawn']);

function toSummary(row: z.infer<typeof Row>, publicApiUrl: string): MyListingSummary {
  const hasResult = WITH_RESULT.has(row.status);
  return {
    id: row.id,
    product: { id: row.productId, brand: row.brand, model: row.model, colorway: row.colorway },
    sizeEu: row.sizeEu,
    condition: row.condition,
    priceCzk: row.priceCzk,
    status: row.status,
    isReserved: row.isReserved,
    thumbUrl: row.thumbKey === null ? null : mediaUrl(publicApiUrl, row.thumbKey),
    aiConditionScore: hasResult ? row.aiConditionScore : null,
    aiAuthenticityPct: hasResult ? row.aiAuthenticityPct : null,
    aiCheckStatus: row.aiCheckStatus,
    photosCount: row.photosCount,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Listings of the seller by status, with a zero where there is none. */
async function countByStatus(tx: Tx, sellerId: string): Promise<MyListingsPage['counts']> {
  const counts = { draft: 0, checking: 0, active: 0, sold: 0, rejected: 0, withdrawn: 0 };
  const groups = await tx.listing.groupBy({ by: ['status'], where: { sellerId }, _count: true });
  for (const { status, _count } of groups) counts[status] = _count;
  return counts;
}

/** `GET /me/listings`: the caller's listings in any status, newest first. */
export async function listMyListings(
  tx: Tx,
  publicApiUrl: string,
  sellerId: string,
  query: MyListingsQuery,
): Promise<MyListingsPage> {
  const fingerprint = await queryFingerprint(query);
  const conditions = [Prisma.sql`l.seller_id = ${sellerId}::uuid`];
  if (query.status?.length) conditions.push(Prisma.sql`l.status::text = any(${query.status}::text[])`);
  if (query.cursor !== undefined) {
    const at = decodeCursor(query.cursor, fingerprint, Position);
    conditions.push(Prisma.sql`(l.created_at, l.id) < (${at.key}::timestamptz, ${at.id}::uuid)`);
  }
  const rows = z.array(Row).parse(
    await tx.$queryRaw`
      select l.id, l.product_id as "productId", p.brand, p.model, p.colorway,
             l.size_eu::float8 as "sizeEu", l.condition::text as condition, l.price_czk as "priceCzk",
             l.status::text as status,
             (l.status = 'active' and coalesce(l.reserved_until > now(), false)) as "isReserved",
             (select ph.thumb_url from public.listing_photos ph where ph.listing_id = l.id
              order by ph.position limit 1) as "thumbKey",
             l.ai_condition_score::int as "aiConditionScore",
             l.ai_authenticity_pct::float8 as "aiAuthenticityPct",
             (select c.status::text from public.ai_checks c where c.listing_id = l.id
              order by c.created_at desc, c.id desc limit 1) as "aiCheckStatus",
             (select count(*)::int from public.listing_photos ph where ph.listing_id = l.id) as "photosCount",
             l.published_at as "publishedAt", l.created_at as "createdAt",
             to_char(l.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "sortKey"
      from public.listings l join public.products p on p.id = l.product_id
      ${whereAll(conditions)}
      order by l.created_at desc, l.id desc
      limit ${query.limit + 1}`,
  );
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => toSummary(row, publicApiUrl)),
    nextCursor:
      last && rows.length > query.limit
        ? encodeCursor(fingerprint, { key: last.sortKey, id: last.id })
        : null,
    counts: await countByStatus(tx, sellerId),
  };
}
