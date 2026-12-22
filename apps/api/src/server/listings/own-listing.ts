import type { ListingState } from '@solecheck/domain';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';

export type OwnListing = {
  id: string;
  status: ListingState;
  version: number;
  productId: string;
  sizeEu: number | null;
  condition: 'new' | 'used' | null;
  priceCzk: number | null;
  isReserved: boolean;
};

/**
 * The caller's listing, locked until the end of the transaction, so what the
 * service decides on cannot change under it. Someone else's listing is the
 * same 404 as a missing one (architecture.md § 10.4).
 */
export async function lockOwnListing(tx: Tx, sellerId: string, listingId: string): Promise<OwnListing> {
  const locked = await tx.$queryRaw<unknown[]>`
    select 1 from public.listings where id = ${listingId}::uuid and seller_id = ${sellerId}::uuid for update`;
  if (locked.length === 0) throw new ApiError(404, 'not_found');
  const row = await tx.listing.findUniqueOrThrow({
    where: { id: listingId },
    select: {
      id: true,
      status: true,
      version: true,
      productId: true,
      sizeEu: true,
      condition: true,
      priceCzk: true,
      reservedUntil: true,
    },
  });
  const { reservedUntil, sizeEu, ...listing } = row;
  return {
    ...listing,
    sizeEu: sizeEu?.toNumber() ?? null,
    isReserved: listing.status === 'active' && reservedUntil !== null && reservedUntil > new Date(),
  };
}
