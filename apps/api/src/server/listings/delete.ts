import { isDeletableListing } from '@solecheck/domain';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { lockOwnListing } from './own-listing.ts';

/** Something that must outlive the listing (an order, a conversation) points to it. */
function isReferenced(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
}

/**
 * `DELETE /listings/{id}`: rows of photos and checks go with the listing; the
 * caller removes the R2 objects once this has committed.
 */
export async function deleteListing(tx: Tx, sellerId: string, listingId: string): Promise<void> {
  const listing = await lockOwnListing(tx, sellerId, listingId);
  if (!isDeletableListing(listing.status)) throw new ApiError(409, 'invalid_state');
  try {
    await tx.listing.delete({ where: { id: listing.id }, select: { id: true } });
  } catch (error) {
    if (isReferenced(error)) throw new ApiError(409, 'invalid_state');
    throw error;
  }
}
