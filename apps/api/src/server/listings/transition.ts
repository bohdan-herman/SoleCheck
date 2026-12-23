import { canTransitionListing, type ListingActor, type ListingState } from '@solecheck/domain';
import type { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';

type Move = {
  listing: { id: string; status: ListingState; version: number };
  to: ListingState;
  actor: ListingActor;
  /** What changes together with the status. */
  data?: Omit<Prisma.ListingUncheckedUpdateManyInput, 'status' | 'version'>;
};

/**
 * The only place that changes `listings.status` (architecture.md § 6). False
 * when the state machine does not know the transition, or when the listing is
 * no longer in the status and version the caller has read: a conditional
 * UPDATE lets exactly one of several competitors through. A reservation that
 * has run out may still be written on the listing; it ends with the status, so
 * a late payment of it finds the pair gone and is refunded (§ 7.2).
 */
export async function transitionListing(tx: Tx, { listing, to, actor, data }: Move): Promise<boolean> {
  if (!canTransitionListing(listing.status, to, actor)) return false;
  const { count } = await tx.listing.updateMany({
    where: { id: listing.id, status: listing.status, version: listing.version },
    data: {
      ...data,
      status: to,
      reservedPaymentId: null,
      reservedUntil: null,
      version: { increment: 1 },
    },
  });
  return count === 1;
}
