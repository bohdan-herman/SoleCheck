import type { ListingDetail, ListingPatch } from '@solecheck/contracts';
import { getListingDetail, type DetailContext } from '../catalog/listing-detail.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { unknownProduct } from './create.ts';
import { lockOwnListing, type OwnListing } from './own-listing.ts';

/** Allowed on a published listing without a new check (architecture.md § 6.1). */
const EDITABLE_WHILE_ACTIVE: ReadonlySet<string> = new Set(['priceCzk', 'description']);

function assertEditable(listing: OwnListing, patch: ListingPatch): void {
  if (listing.status === 'draft') return;
  if (listing.status !== 'active') throw new ApiError(409, 'invalid_state');
  // The buyer is paying the price they have seen.
  if (listing.isReserved) throw new ApiError(409, 'reserved');
  if (!Object.keys(patch).every((field) => EDITABLE_WHILE_ACTIVE.has(field))) {
    throw new ApiError(409, 'invalid_state');
  }
}

/** A model that is gone from the catalogue cannot be chosen; keeping the one the draft has is fine. */
async function assertSellable(tx: Tx, listing: OwnListing, productId: string | undefined): Promise<void> {
  if (productId === undefined || productId === listing.productId) return;
  const product = await tx.product.findFirst({
    where: { id: productId, isArchived: false },
    select: { id: true },
  });
  if (!product) throw unknownProduct();
}

/** `PATCH /listings/{id}`; `expectedVersion` comes from `If-Match`. */
export async function updateListing(
  tx: Tx,
  ctx: DetailContext,
  sellerId: string,
  listingId: string,
  { patch, expectedVersion }: { patch: ListingPatch; expectedVersion: number | null },
): Promise<ListingDetail> {
  const listing = await lockOwnListing(tx, sellerId, listingId);
  if (expectedVersion !== null && expectedVersion !== listing.version) {
    throw new ApiError(409, 'version_conflict');
  }
  assertEditable(listing, patch);
  await assertSellable(tx, listing, patch.productId);
  const { count } = await tx.listing.updateMany({
    where: { id: listing.id, status: listing.status, version: listing.version },
    data: {
      ...(patch.productId === undefined ? {} : { productId: patch.productId }),
      ...(patch.sizeEu === undefined ? {} : { sizeEu: patch.sizeEu }),
      ...(patch.condition === undefined ? {} : { condition: patch.condition }),
      // Whoever had the pair reserved until a moment ago was to pay another price.
      ...(patch.priceCzk === undefined
        ? {}
        : { priceCzk: patch.priceCzk, reservedPaymentId: null, reservedUntil: null }),
      ...(patch.description === undefined ? {} : { description: patch.description }),
      version: { increment: 1 },
    },
  });
  if (count === 0) throw new ApiError(409, 'version_conflict');
  return getListingDetail(tx, ctx, listing.id);
}
