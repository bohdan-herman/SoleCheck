import type { ListingDetail } from '@solecheck/contracts';
import { getListingDetail, type DetailContext } from '../catalog/listing-detail.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { lockOwnListing } from './own-listing.ts';
import { transitionListing } from './transition.ts';

type SellerAction = (
  tx: Tx,
  ctx: DetailContext,
  sellerId: string,
  listingId: string,
) => Promise<ListingDetail>;

/** checking → draft, as long as the check waits in the queue: whoever changes its row first wins. */
export const unsubmitListing: SellerAction = async (tx, ctx, sellerId, listingId) => {
  const listing = await lockOwnListing(tx, sellerId, listingId);
  if (listing.status !== 'checking') throw new ApiError(409, 'invalid_state');
  const { count } = await tx.aiCheck.updateMany({
    where: { listingId, status: 'queued' },
    data: { status: 'failed', completedAt: new Date() },
  });
  if (count === 0) throw new ApiError(409, 'invalid_state');
  if (!(await transitionListing(tx, { listing, to: 'draft', actor: 'seller' }))) {
    throw new ApiError(409, 'invalid_state');
  }
  return getListingDetail(tx, ctx, listingId);
};

/** active → withdrawn («Stáhnout z prodeje», D2-9), not while somebody is paying. */
export const withdrawListing: SellerAction = async (tx, ctx, sellerId, listingId) => {
  const listing = await lockOwnListing(tx, sellerId, listingId);
  if (listing.isReserved) throw new ApiError(409, 'reserved');
  if (!(await transitionListing(tx, { listing, to: 'withdrawn', actor: 'seller' }))) {
    throw new ApiError(409, 'invalid_state');
  }
  return getListingDetail(tx, ctx, listingId);
};

/**
 * active, withdrawn or rejected → draft. The result of the old check no
 * longer describes the listing, so it stays only in the history.
 */
export const reopenListing: SellerAction = async (tx, ctx, sellerId, listingId) => {
  const listing = await lockOwnListing(tx, sellerId, listingId);
  if (listing.isReserved) throw new ApiError(409, 'reserved');
  // The state machine also has checking → draft, but that is `unsubmit` with its own condition.
  const moved =
    listing.status !== 'checking' &&
    (await transitionListing(tx, {
      listing,
      to: 'draft',
      actor: 'seller',
      data: { publishedAt: null, currentAiCheckId: null, aiConditionScore: null, aiAuthenticityPct: null },
    }));
  if (!moved) throw new ApiError(409, 'invalid_state');
  return getListingDetail(tx, ctx, listingId);
};
