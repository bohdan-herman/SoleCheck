import { z } from 'zod';
import { BrandName, MAX_FILTER_VALUES } from './catalog.ts';
import {
  Cursor,
  cursorPage,
  Limit,
  ListingCondition,
  ListingStatus,
  PrimaryColor,
  ProductCategory,
  ProductGender,
  SizeEu,
  SizeSystem,
  Uuid,
} from './common.ts';
import { boolParam, halfStepParam, intParam, listParam, SearchText } from './query.ts';

const IsoDateTime = z.iso.datetime({ offset: true });

/** api.yaml `ListingCard`; size, condition and price are null only in a draft of `/me/listings`. */
export const ListingCard = z.object({
  id: Uuid,
  product: z.object({ id: Uuid, brand: z.string(), model: z.string(), colorway: z.string() }),
  sizeEu: SizeEu.nullable(),
  condition: ListingCondition.nullable(),
  priceCzk: z.number().int().nullable(),
  status: ListingStatus,
  isReserved: z.boolean(),
  thumbUrl: z.url().nullable(),
  aiConditionScore: z.number().int().nullable(),
  aiAuthenticityPct: z.number().nullable(),
  publishedAt: IsoDateTime.nullable(),
});
export type ListingCard = z.infer<typeof ListingCard>;

/** `total` counts the whole filter and comes with the first page only. */
export const ListingPage = cursorPage(ListingCard).extend({ total: z.number().int().nullable() });
export type ListingPage = z.infer<typeof ListingPage>;

export const ListingSort = z.enum(['newest', 'price_asc', 'price_desc', 'ai_desc']);
export type ListingSort = z.infer<typeof ListingSort>;

/** Limits of the single-value filters; the app's inputs use the same ones. */
export const RELEASE_YEAR_MIN = 1970;
export const RELEASE_YEAR_MAX = 2100;
/** Highest listing price (CHECK `listings_price_ck`) with room for a careless filter value. */
const PRICE_FILTER_MAX = 100_000_000;

const ReleaseYear = intParam(RELEASE_YEAR_MIN, RELEASE_YEAR_MAX);
const Price = intParam(0, PRICE_FILTER_MAX);

/** `GET /listings` (operationId `searchListings`), parsed from the URL. */
export const SearchListingsQuery = z
  .object({
    q: SearchText.optional(),
    productId: listParam(Uuid, MAX_FILTER_VALUES).optional(),
    brand: listParam(BrandName, MAX_FILTER_VALUES).optional(),
    sizeEu: listParam(halfStepParam(16, 52), MAX_FILTER_VALUES).optional(),
    /** Sizes in `sizeSystem`; the server converts US and UK by each brand's chart. */
    size: listParam(halfStepParam(1, 52), MAX_FILTER_VALUES).optional(),
    sizeSystem: SizeSystem.default('EU'),
    priceMin: Price.optional(),
    priceMax: Price.optional(),
    condition: ListingCondition.optional(),
    minAiScore: intParam(1, 10).optional(),
    color: listParam(PrimaryColor, 12).optional(),
    category: listParam(ProductCategory, MAX_FILTER_VALUES).optional(),
    gender: listParam(ProductGender, MAX_FILTER_VALUES).optional(),
    releaseYearMin: ReleaseYear.optional(),
    releaseYearMax: ReleaseYear.optional(),
    /** The MVP has no auctions (decisions.md #2). */
    saleType: z.literal('fixed').optional(),
    includeSold: boolParam.default(false),
    sort: ListingSort.default('newest'),
    cursor: Cursor.optional(),
    limit: Limit,
  })
  .refine((query) => query.sizeEu === undefined || query.size === undefined, {
    path: ['size'],
    error: 'use either sizeEu or size with sizeSystem',
  });
export type SearchListingsQuery = z.output<typeof SearchListingsQuery>;

/** The keys that repeat in the URL, one value each. */
export const SEARCH_LISTINGS_LISTS = [
  'productId',
  'brand',
  'sizeEu',
  'size',
  'color',
  'category',
  'gender',
] as const satisfies readonly (keyof SearchListingsQuery)[];
