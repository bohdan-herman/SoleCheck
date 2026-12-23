import { ListingCondition, ListingStatus, type ListingCard } from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import { mediaUrl } from '../media/keys.ts';

/** What a card shows, from `listings l` joined with its `products p`. */
export const CARD_COLUMNS = Prisma.sql`
             l.id, l.product_id as "productId", p.brand, p.model, p.colorway,
             l.size_eu::float8 as "sizeEu", l.condition::text as condition, l.price_czk as "priceCzk",
             l.status::text as status,
             (l.status = 'active' and coalesce(l.reserved_until > now(), false)) as "isReserved",
             (select ph.thumb_url from public.listing_photos ph where ph.listing_id = l.id
              order by ph.position limit 1) as "thumbKey",
             l.ai_condition_score::int as "aiConditionScore",
             l.ai_authenticity_pct::float8 as "aiAuthenticityPct",
             l.published_at as "publishedAt"`;

/** A row of a listing that has been on sale: everything a draft may lack is there (`listings_complete_ck`). */
export const CardRow = z.object({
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
});
export type CardRow = z.infer<typeof CardRow>;

export function toCard(row: CardRow, publicApiUrl: string): ListingCard {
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
