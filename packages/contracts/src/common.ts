import { PHOTO_ANGLES, PRIMARY_COLORS, SIZE_SYSTEMS } from '@solecheck/domain';
import { z } from 'zod';

/**
 * Shared building blocks of docs/api.yaml (`components`): the error envelope,
 * cursor pagination and the enums. Every response the app reads and every
 * request the Worker accepts is parsed with a schema from this package.
 */

export const Uuid = z.uuid();

// ── enums (api.yaml components.schemas, Postgres enum types of the same values) ──

export const UserRole = z.enum(['customer', 'admin']);
export type UserRole = z.infer<typeof UserRole>;

export const ListingStatus = z.enum(['draft', 'checking', 'active', 'sold', 'rejected', 'withdrawn']);
export type ListingStatus = z.infer<typeof ListingStatus>;

export const ListingCondition = z.enum(['new', 'used']);
export type ListingCondition = z.infer<typeof ListingCondition>;

/** The schema keeps `auction` (decisions.md #2), but the MVP creates only `fixed`. */
export const SaleType = z.enum(['fixed', 'auction']);
export type SaleType = z.infer<typeof SaleType>;

export const ProductCategory = z.enum(['lifestyle', 'running', 'basketball', 'skate']);
export type ProductCategory = z.infer<typeof ProductCategory>;

export const ProductGender = z.enum(['men', 'women', 'unisex', 'kids']);
export type ProductGender = z.infer<typeof ProductGender>;

export const PrimaryColor = z.enum(PRIMARY_COLORS);
export type PrimaryColor = z.infer<typeof PrimaryColor>;

export const PhotoAngle = z.enum(PHOTO_ANGLES);
export type PhotoAngle = z.infer<typeof PhotoAngle>;

export const AiVerdict = z.enum(['ok', 'suspicious', 'fake']);
export type AiVerdict = z.infer<typeof AiVerdict>;

export const AiCheckStatus = z.enum(['queued', 'running', 'completed', 'needs_review', 'reviewed', 'failed']);
export type AiCheckStatus = z.infer<typeof AiCheckStatus>;

export const ShippingMethod = z.enum(['zasilkovna', 'ppl', 'balikovna']);
export type ShippingMethod = z.infer<typeof ShippingMethod>;

export const PaymentStatus = z.enum(['pending', 'paid', 'refunded']);
export type PaymentStatus = z.infer<typeof PaymentStatus>;

export const OrderStatus = z.enum(['new', 'shipped', 'delivered', 'cancelled']);
export type OrderStatus = z.infer<typeof OrderStatus>;

export const PaymentIntentStatus = z.enum([
  'requires_payment',
  'processing',
  'succeeded',
  'canceled',
  'refunded',
  'partially_refunded',
]);
export type PaymentIntentStatus = z.infer<typeof PaymentIntentStatus>;

export const ReportReason = z.enum(['spam', 'abuse', 'scam', 'other']);
export type ReportReason = z.infer<typeof ReportReason>;

export const ReportStatus = z.enum(['open', 'resolved', 'message_hidden']);
export type ReportStatus = z.infer<typeof ReportStatus>;

export const PayoutStatus = z.enum(['requested', 'approved', 'paid', 'rejected']);
export type PayoutStatus = z.infer<typeof PayoutStatus>;

export const SizeSystem = z.enum(SIZE_SYSTEMS);
export type SizeSystem = z.infer<typeof SizeSystem>;

/** EU size, 16–52 in steps of 0.5 (the only size stored, decisions.md #10). */
export const SizeEu = z
  .number()
  .min(16)
  .max(52)
  .refine((size) => Number.isInteger(size * 2), { error: 'size must be a multiple of 0.5' });
export type SizeEu = z.infer<typeof SizeEu>;

// ── errors ──

/** Machine codes of `Error.error.code`; clients branch on these, never on `message`. */
export const ApiErrorCode = z.enum([
  'validation_failed',
  'unauthenticated',
  'forbidden',
  'not_found',
  'email_not_verified',
  'email_taken',
  'weak_password',
  'invalid_credentials',
  'google_account',
  'reauth_required',
  'invalid_code',
  'code_expired',
  'too_many_attempts',
  'no_password',
  'invalid_redirect_uri',
  'invalid_ticket',
  'invalid_state',
  'version_conflict',
  'reserved',
  'photos_incomplete',
  'listing_incomplete',
  'product_archived',
  'own_listing',
  'own_message',
  'listing_unavailable',
  'payment_too_large',
  'payment_provider_error',
  'funds_released',
  'refund_in_progress',
  'insufficient_funds',
  'below_minimum',
  'payout_open',
  'payout_details_missing',
  'invalid_iban',
  'open_orders',
  'wallet_not_empty',
  'last_admin',
  'own_role',
  'sku_taken',
  'payload_too_large',
  'unsupported_media_type',
  'idempotency_mismatch',
  'rate_limited',
  'ai_daily_cap',
  'internal_error',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;

export const ValidationIssue = z.object({ path: z.string(), message: z.string() });
export type ValidationIssue = z.infer<typeof ValidationIssue>;

/** Optional structured details; open for codes that carry more (api.yaml `additionalProperties: true`). */
export const ApiErrorDetails = z.looseObject({
  issues: z.array(ValidationIssue).optional(),
  listingIds: z.array(Uuid).optional(),
});
export type ApiErrorDetails = z.infer<typeof ApiErrorDetails>;

/** Every non-2xx JSON response of `/api/v1` (api.yaml `Error`). */
export const ApiErrorBody = z.strictObject({
  error: z.strictObject({
    code: ApiErrorCode,
    /** Czech text that the app may show to the user. */
    message: z.string(),
    requestId: z.string(),
    details: ApiErrorDetails.optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;

// ── cursor pagination ──

/** Opaque keyset cursor (base64url); valid only with the same filters and sort. */
export const Cursor = z.string().max(512);

/** `null` marks the last page. */
export const NextCursor = Cursor.nullable();

export const Limit = z.coerce.number().int().min(1).max(50).default(20);

/** The `{ items, nextCursor }` envelope of every paginated list. */
export function cursorPage<Item extends z.ZodType>(item: Item) {
  return z.object({ items: z.array(item), nextCursor: NextCursor });
}
