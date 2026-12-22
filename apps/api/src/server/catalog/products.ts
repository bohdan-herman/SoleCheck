import {
  PrimaryColor,
  ProductCategory,
  ProductGender,
  type ListProductsQuery,
  type Product,
  type ProductPage,
} from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';
import { mediaUrl } from '../media/keys.ts';
import { ApiError } from '../security/errors.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from './cursor.ts';
import { searchConditions, whereAll } from './sql.ts';

/** What the catalogue functions need to know about the caller and the deployment. */
export type CatalogContext = { isAdmin: boolean; publicApiUrl: string };

/** `products` as both raw SQL and the Prisma client return it. */
export const ProductRow = z.object({
  id: z.uuid(),
  brand: z.string(),
  model: z.string(),
  colorway: z.string(),
  primaryColor: PrimaryColor,
  category: ProductCategory,
  gender: ProductGender,
  sku: z.string(),
  releaseDate: z.date().nullable(),
  /** R2 key, not a URL (architecture.md § 5.3). */
  imageUrl: z.string().nullable(),
  isArchived: z.boolean(),
});
type ProductRow = z.infer<typeof ProductRow>;

/** Columns of `products p` under the names of `ProductRow`. */
export const PRODUCT_COLUMNS = Prisma.sql`
  p.id, p.brand, p.model, p.colorway, p.primary_color as "primaryColor", p.category::text as category,
  p.gender::text as gender, p.sku, p.release_date as "releaseDate", p.image_url as "imageUrl",
  p.is_archived as "isArchived"`;

export function toProduct(row: ProductRow, publicApiUrl: string): Product {
  return {
    ...row,
    releaseDate: row.releaseDate?.toISOString().slice(0, 10) ?? null,
    imageUrl: row.imageUrl === null ? null : mediaUrl(publicApiUrl, row.imageUrl),
  };
}

const NamePosition = z.object({
  brand: z.string(),
  model: z.string(),
  colorway: z.string(),
  id: z.uuid(),
});
const PopularPosition = NamePosition.extend({ count: z.number().int().min(0) });

const CountedRow = ProductRow.extend({ count: z.number().int() });

/** Rows after `cursor` in the order of `sort`; popularity is the number of active listings. */
function afterCursor(query: ListProductsQuery, fingerprint: string): Prisma.Sql[] {
  if (query.cursor === undefined) return [];
  const names = Prisma.sql`(p.brand, p.model, p.colorway, p.id)`;
  if (query.sort === 'name') {
    const at = decodeCursor(query.cursor, fingerprint, NamePosition);
    return [Prisma.sql`${names} > (${at.brand}, ${at.model}, ${at.colorway}, ${at.id}::uuid)`];
  }
  const at = decodeCursor(query.cursor, fingerprint, PopularPosition);
  return [
    Prisma.sql`(coalesce(a.count, 0) < ${at.count} or (coalesce(a.count, 0) = ${at.count}
      and ${names} > (${at.brand}, ${at.model}, ${at.colorway}, ${at.id}::uuid)))`,
  ];
}

/** `GET /products`: the model catalogue for selling (P1), the model filter (C2) and the admin list. */
export async function listProducts(
  tx: Tx,
  ctx: CatalogContext,
  query: ListProductsQuery,
): Promise<ProductPage> {
  const withArchived = query.includeArchived && ctx.isAdmin;
  const { limit } = query;
  const fingerprint = await queryFingerprint({ ...query, includeArchived: withArchived });
  const conditions = [
    ...(withArchived ? [] : [Prisma.sql`not p.is_archived`]),
    ...(query.q === undefined ? [] : searchConditions(query.q)),
    ...(query.brand?.length ? [Prisma.sql`p.brand = any(${query.brand}::text[])`] : []),
    ...afterCursor(query, fingerprint),
  ];
  const popularFirst = query.sort === 'popular' ? Prisma.sql`coalesce(a.count, 0) desc,` : Prisma.empty;
  const rows = z.array(CountedRow).parse(
    await tx.$queryRaw`
      select ${PRODUCT_COLUMNS}, coalesce(a.count, 0) as count
      from public.products p
      left join (
        select product_id, count(*)::int as count from public.listings where status = 'active' group by product_id
      ) a on a.product_id = p.id
      ${whereAll(conditions)}
      order by ${popularFirst} p.brand, p.model, p.colorway, p.id
      limit ${limit + 1}`,
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(({ count, ...row }) => ({
      ...toProduct(row, ctx.publicApiUrl),
      activeListingsCount: count,
    })),
    nextCursor:
      last && rows.length > limit
        ? encodeCursor(fingerprint, {
            brand: last.brand,
            model: last.model,
            colorway: last.colorway,
            id: last.id,
            ...(query.sort === 'popular' ? { count: last.count } : {}),
          })
        : null,
  };
}

/** `GET /products/{productId}`; an archived model exists only for admins. */
export async function getProduct(tx: Tx, ctx: CatalogContext, productId: string): Promise<Product> {
  const conditions = [
    Prisma.sql`p.id = ${productId}::uuid`,
    ...(ctx.isAdmin ? [] : [Prisma.sql`not p.is_archived`]),
  ];
  const [row] = z
    .array(ProductRow)
    .parse(await tx.$queryRaw`select ${PRODUCT_COLUMNS} from public.products p ${whereAll(conditions)}`);
  if (!row) throw new ApiError(404, 'not_found');
  return toProduct(row, ctx.publicApiUrl);
}
