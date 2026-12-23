import { LISTING_DESCRIPTION_MAX, LISTING_PRICE_MAX_CZK, LISTING_PRICE_MIN_CZK } from '@solecheck/domain';
import { z } from 'zod';
import { AiDefectCode, AiDefectSeverity } from './ai.ts';
import { BrandName, MAX_FILTER_VALUES, Product } from './catalog.ts';
import {
  AiCheckStatus,
  AiVerdict,
  Cursor,
  cursorPage,
  Limit,
  ListingCondition,
  ListingStatus,
  PhotoAngle,
  PrimaryColor,
  ProductCategory,
  ProductGender,
  SaleType,
  SizeEu,
  SizeSystem,
  Uuid,
} from './common.ts';
import { boolParam, freeText, halfStepParam, intParam, listParam, SearchText } from './query.ts';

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

/** What anyone may know about a user (api.yaml `PublicUser`). */
export const PublicUser = z.object({ id: Uuid, name: z.string(), memberSinceYear: z.number().int() });
export type PublicUser = z.infer<typeof PublicUser>;

export const ListingPhoto = z.object({
  id: Uuid,
  angle: PhotoAngle,
  position: z.number().int().min(0).max(5),
  url: z.url(),
  thumbUrl: z.url(),
  width: z.number().int(),
  height: z.number().int(),
});
export type ListingPhoto = z.infer<typeof ListingPhoto>;

/** api.yaml `AiDefect`; the model's own answer (`AiDefect` in ai.ts) spells `label_cs`. */
export const AiCardDefect = z.strictObject({
  code: AiDefectCode,
  labelCs: z.string().max(80),
  angle: PhotoAngle,
  severity: AiDefectSeverity,
});
export type AiCardDefect = z.infer<typeof AiCardDefect>;

/** api.yaml `AiCardPublic`: what a buyer sees of the check a listing was published with. */
export const AiCardPublic = z.object({
  aiCheckId: Uuid,
  authenticityPct: z.number(),
  conditionScore: z.number().int().min(1).max(10),
  verdict: AiVerdict,
  defects: z.array(AiCardDefect),
  summaryCs: z.string().nullable().optional(),
  reviewedByHuman: z.boolean(),
  modelVersion: z.string(),
  checkedAt: IsoDateTime,
});
export type AiCardPublic = z.infer<typeof AiCardPublic>;

export const AiReviewReason = z.enum([
  'low_authenticity',
  'suspicious',
  'fake',
  'sku_mismatch',
  'unusable_photo',
  'ai_failed',
]);
export type AiReviewReason = z.infer<typeof AiReviewReason>;

/** api.yaml `AiCheck`, for the seller and admins; the result stays empty for the seller until it is decided. */
export const AiCheck = z.object({
  id: Uuid,
  listingId: Uuid,
  status: AiCheckStatus,
  authenticityPct: z.number().nullable(),
  conditionScore: z.number().int().nullable(),
  verdict: AiVerdict.nullable(),
  defects: z.array(AiCardDefect),
  angleChecks: z.array(
    z.object({
      angle: PhotoAngle,
      status: z.enum(['ok', 'warn', 'unusable']),
      noteCs: z.string().nullable(),
    }),
  ),
  labelSkuRead: z.string().nullable(),
  summaryCs: z.string().nullable(),
  reviewReason: AiReviewReason.nullable(),
  reviewNote: z.string().nullable(),
  reviewedByHuman: z.boolean(),
  attempts: z.number().int(),
  modelVersion: z.string(),
  durationMs: z.number().int().nullable(),
  createdAt: IsoDateTime,
  completedAt: IsoDateTime.nullable(),
});
export type AiCheck = z.infer<typeof AiCheck>;

/** `GET /listings/{id}/ai-checks`, newest first. */
export const AiCheckList = z.object({ items: z.array(AiCheck) });
export type AiCheckList = z.infer<typeof AiCheckList>;

export const OtherSize = z.object({
  listingId: Uuid,
  sizeEu: SizeEu,
  priceCzk: z.number().int(),
  condition: ListingCondition,
});
export type OtherSize = z.infer<typeof OtherSize>;

/** api.yaml `ListingDetail` (operationId `getListing`). */
export const ListingDetail = z.object({
  id: Uuid,
  product: Product,
  seller: PublicUser,
  sizeEu: SizeEu.nullable(),
  condition: ListingCondition.nullable(),
  priceCzk: z.number().int().nullable(),
  saleType: SaleType,
  status: ListingStatus,
  description: z.string().nullable(),
  photos: z.array(ListingPhoto),
  aiCard: AiCardPublic.nullable(),
  /** Present only for the seller and admins. */
  latestAiCheck: AiCheck.nullable().optional(),
  isReserved: z.boolean(),
  isOwn: z.boolean(),
  otherSizes: z.array(OtherSize),
  version: z.number().int(),
  publishedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type ListingDetail = z.infer<typeof ListingDetail>;

// ── selling ──

const ListingPrice = z.number().int().min(LISTING_PRICE_MIN_CZK).max(LISTING_PRICE_MAX_CZK);

/** What a seller may fill in; sent one by one, so each may be missing. */
const EDITABLE_FIELDS = {
  sizeEu: SizeEu.optional(),
  condition: ListingCondition.optional(),
  priceCzk: ListingPrice.optional(),
  description: freeText(LISTING_DESCRIPTION_MAX).nullable().optional(),
};

/** `POST /listings`: a draft needs only its model (P1). */
export const ListingInput = z.strictObject({
  productId: Uuid,
  ...EDITABLE_FIELDS,
  /** The MVP has no auctions (decisions.md #2). */
  saleType: z.literal('fixed').default('fixed'),
});
export type ListingInput = z.output<typeof ListingInput>;

/** `PATCH /listings/{id}`: all of it in a draft, only price and description while on sale. */
export const ListingPatch = z
  .strictObject({ productId: Uuid.optional(), ...EDITABLE_FIELDS })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    error: 'at least one field is required',
  });
export type ListingPatch = z.output<typeof ListingPatch>;

/** api.yaml `MyListingSummary`: a row of `/me/listings`. */
export const MyListingSummary = ListingCard.extend({
  aiCheckStatus: AiCheckStatus.nullable(),
  /** Of the six required ones; tells what a draft still lacks. */
  photosCount: z.number().int(),
  createdAt: IsoDateTime,
});
export type MyListingSummary = z.infer<typeof MyListingSummary>;

/** `counts` is about all listings of the caller, whatever the filter and the page. */
export const MyListingsPage = cursorPage(MyListingSummary).extend({
  counts: z.record(ListingStatus, z.number().int()),
});
export type MyListingsPage = z.infer<typeof MyListingsPage>;

/** `GET /me/listings` (operationId `listMyListings`), parsed from the URL. */
export const MyListingsQuery = z.object({
  status: listParam(ListingStatus, ListingStatus.options.length).optional(),
  cursor: Cursor.optional(),
  limit: Limit,
});
export type MyListingsQuery = z.output<typeof MyListingsQuery>;
