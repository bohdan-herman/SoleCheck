import {
  ListingCondition,
  ListingStatus,
  ProductGender,
  type ListingCard,
  type ListingPage,
  type ListingSort,
  type SearchListingsQuery,
} from '@solecheck/contracts';
import { euSizesFor } from '@solecheck/domain';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';
import { mediaUrl } from '../media/keys.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from './cursor.ts';
import { searchConditions, whereAll } from './sql.ts';

/** Microseconds matter: two listings published in one millisecond must not swallow each other. */
const Timestamp = z.string().regex(/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const TimePosition = z.object({ key: Timestamp.pipe(z.iso.datetime()), id: z.uuid() });
const NumberPosition = z.object({ key: z.number().int().min(0).max(1_000_000), id: z.uuid() });

type SortPlan = {
  /** Sort key as the cursor carries it. */
  key: Prisma.Sql;
  orderBy: Prisma.Sql;
  /** Rows strictly after the position in `cursor`. */
  after: (cursor: string, fingerprint: string) => Prisma.Sql;
};

/** Without an AI score (a manual approval after a failed check) a pair goes last. */
const AI_SCORE = Prisma.sql`coalesce(l.ai_condition_score, 0)`;

/**
 * Orders follow the partial indexes of migration 0003, `id` breaking ties. The
 * redundant `<=`/`>=` on the key alone gives the index a range to start from.
 */
const SORTS: Readonly<Record<ListingSort, SortPlan>> = {
  newest: {
    key: Prisma.sql`to_char(l.published_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    orderBy: Prisma.sql`l.published_at desc, l.id`,
    after: (cursor, fingerprint) => {
      const at = decodeCursor(cursor, fingerprint, TimePosition);
      return Prisma.sql`l.published_at <= ${at.key}::timestamptz
        and (l.published_at < ${at.key}::timestamptz or l.id > ${at.id}::uuid)`;
    },
  },
  price_asc: {
    key: Prisma.sql`l.price_czk`,
    orderBy: Prisma.sql`l.price_czk, l.id`,
    after: (cursor, fingerprint) => {
      const at = decodeCursor(cursor, fingerprint, NumberPosition);
      return Prisma.sql`l.price_czk >= ${at.key}::int and (l.price_czk > ${at.key}::int or l.id > ${at.id}::uuid)`;
    },
  },
  price_desc: {
    key: Prisma.sql`l.price_czk`,
    orderBy: Prisma.sql`l.price_czk desc, l.id desc`,
    after: (cursor, fingerprint) => {
      const at = decodeCursor(cursor, fingerprint, NumberPosition);
      return Prisma.sql`l.price_czk <= ${at.key}::int and (l.price_czk < ${at.key}::int or l.id < ${at.id}::uuid)`;
    },
  },
  ai_desc: {
    key: AI_SCORE,
    orderBy: Prisma.sql`${AI_SCORE} desc, l.id`,
    after: (cursor, fingerprint) => {
      const at = decodeCursor(cursor, fingerprint, NumberPosition);
      return Prisma.sql`(${AI_SCORE} < ${at.key}::int or (${AI_SCORE} = ${at.key}::int and l.id > ${at.id}::uuid))`;
    },
  },
};

const BrandGender = z.object({ brand: z.string(), gender: ProductGender });

/**
 * US and UK sizes mean another EU size at every brand and gender (decisions.md
 * #10), so the filter becomes a list of (brand, gender, EU size).
 */
async function convertedSizeCondition(
  tx: Tx,
  system: 'US' | 'UK',
  sizes: readonly number[],
): Promise<Prisma.Sql> {
  const kinds = z
    .array(BrandGender)
    .parse(await tx.$queryRaw`select distinct brand, gender::text as gender from public.products`);
  const wanted = kinds.flatMap(({ brand, gender }) =>
    sizes
      .flatMap((size) => euSizesFor(brand, system, size, gender))
      .map((sizeEu) => ({ brand, gender, sizeEu })),
  );
  return Prisma.sql`(p.brand, p.gender::text, l.size_eu) in (
    select * from unnest(${wanted.map((w) => w.brand)}::text[], ${wanted.map((w) => w.gender)}::text[],
                         ${wanted.map((w) => w.sizeEu)}::numeric[]))`;
}

async function sizeConditions(tx: Tx, query: SearchListingsQuery): Promise<Prisma.Sql[]> {
  const inEu = query.sizeEu ?? (query.sizeSystem === 'EU' ? query.size : undefined);
  if (inEu?.length) return [Prisma.sql`l.size_eu = any(${inEu}::numeric[])`];
  if (query.size?.length && query.sizeSystem !== 'EU') {
    return [await convertedSizeCondition(tx, query.sizeSystem, query.size)];
  }
  return [];
}

function listingConditions(query: SearchListingsQuery): Prisma.Sql[] {
  const conditions = [
    query.includeSold ? Prisma.sql`l.status in ('active', 'sold')` : Prisma.sql`l.status = 'active'`,
  ];
  if (query.productId?.length) conditions.push(Prisma.sql`l.product_id = any(${query.productId}::uuid[])`);
  if (query.priceMin !== undefined) conditions.push(Prisma.sql`l.price_czk >= ${query.priceMin}::int`);
  if (query.priceMax !== undefined) conditions.push(Prisma.sql`l.price_czk <= ${query.priceMax}::int`);
  if (query.condition) {
    conditions.push(Prisma.sql`l.condition = ${query.condition}::public.listing_condition`);
  }
  if (query.minAiScore !== undefined) {
    conditions.push(Prisma.sql`l.ai_condition_score >= ${query.minAiScore}::int`);
  }
  return conditions;
}

function productConditions(query: SearchListingsQuery): Prisma.Sql[] {
  const conditions = query.q === undefined ? [] : searchConditions(query.q);
  if (query.brand?.length) conditions.push(Prisma.sql`p.brand = any(${query.brand}::text[])`);
  if (query.color?.length) conditions.push(Prisma.sql`p.primary_color = any(${query.color}::text[])`);
  if (query.category?.length) conditions.push(Prisma.sql`p.category::text = any(${query.category}::text[])`);
  if (query.gender?.length) conditions.push(Prisma.sql`p.gender::text = any(${query.gender}::text[])`);
  if (query.releaseYearMin !== undefined) {
    conditions.push(Prisma.sql`p.release_date >= make_date(${query.releaseYearMin}::int, 1, 1)`);
  }
  if (query.releaseYearMax !== undefined) {
    conditions.push(Prisma.sql`p.release_date <= make_date(${query.releaseYearMax}::int, 12, 31)`);
  }
  return conditions;
}

export type ListingSearch = { page: Prisma.Sql; total: Prisma.Sql };

/** The two statements of a search; separate from running them so a test can EXPLAIN exactly these. */
export async function buildListingSearch(
  tx: Tx,
  query: SearchListingsQuery,
  fingerprint: string,
): Promise<ListingSearch> {
  const { key, orderBy, after } = SORTS[query.sort];
  // First, so a bad cursor is refused before any query runs.
  const position = query.cursor === undefined ? [] : [after(query.cursor, fingerprint)];
  const filters = [
    ...listingConditions(query),
    ...productConditions(query),
    ...(await sizeConditions(tx, query)),
  ];
  const from = Prisma.sql`from public.listings l join public.products p on p.id = l.product_id`;
  return {
    page: Prisma.sql`
      select l.id, l.product_id as "productId", p.brand, p.model, p.colorway,
             l.size_eu::float8 as "sizeEu", l.condition::text as condition, l.price_czk as "priceCzk",
             l.status::text as status,
             (l.status = 'active' and coalesce(l.reserved_until > now(), false)) as "isReserved",
             (select ph.thumb_url from public.listing_photos ph where ph.listing_id = l.id
              order by ph.position limit 1) as "thumbKey",
             l.ai_condition_score::int as "aiConditionScore",
             l.ai_authenticity_pct::float8 as "aiAuthenticityPct",
             l.published_at as "publishedAt", ${key} as "sortKey"
      ${from}
      ${whereAll([...filters, ...position])}
      order by ${orderBy}
      limit ${query.limit + 1}`,
    total: Prisma.sql`select count(*)::int as total ${from} ${whereAll(filters)}`,
  };
}

const CardRow = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  brand: z.string(),
  model: z.string(),
  colorway: z.string(),
  sizeEu: z.number(),
  condition: ListingCondition,
  priceCzk: z.number().int(),
  status: ListingStatus,
  isReserved: z.boolean(),
  /** R2 key of the first photo; the object itself may be missing, the app has a placeholder. */
  thumbKey: z.string().nullable(),
  aiConditionScore: z.number().int().nullable(),
  aiAuthenticityPct: z.number().nullable(),
  publishedAt: z.date(),
  sortKey: z.union([z.string(), z.number()]),
});
type CardRow = z.infer<typeof CardRow>;

function toCard(row: CardRow, publicApiUrl: string): ListingCard {
  return {
    id: row.id,
    product: { id: row.productId, brand: row.brand, model: row.model, colorway: row.colorway },
    sizeEu: row.sizeEu,
    condition: row.condition,
    priceCzk: row.priceCzk,
    status: row.status,
    isReserved: row.isReserved,
    thumbUrl: row.thumbKey === null ? null : mediaUrl(publicApiUrl, row.thumbKey),
    aiConditionScore: row.aiConditionScore,
    aiAuthenticityPct: row.aiAuthenticityPct,
    publishedAt: row.publishedAt.toISOString(),
  };
}

const TotalRows = z.tuple([z.object({ total: z.number().int() })]);

/** `GET /listings`: the public catalogue of listings. */
export async function searchListings(
  tx: Tx,
  publicApiUrl: string,
  query: SearchListingsQuery,
): Promise<ListingPage> {
  const fingerprint = await queryFingerprint(query);
  const search = await buildListingSearch(tx, query, fingerprint);
  const rows = z.array(CardRow).parse(await tx.$queryRaw(search.page));
  const total =
    query.cursor === undefined ? TotalRows.parse(await tx.$queryRaw(search.total))[0].total : null;
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => toCard(row, publicApiUrl)),
    nextCursor:
      last && rows.length > query.limit
        ? encodeCursor(fingerprint, { key: last.sortKey, id: last.id })
        : null,
    total,
  };
}
