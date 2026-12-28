import type { ListingState } from '@solecheck/domain';
import { z } from 'zod';
import type { Tx } from '../db/request-context.ts';
import { deleteEmptyConversations } from './delete.ts';
import { transitionListing } from './transition.ts';

/** What is on sale, on its way there, or not finished; the rest has ended before. */
const UNFINISHED = ['draft', 'checking', 'active'] as const satisfies readonly ListingState[];
const UNFINISHED_CHECKS = ['queued', 'running', 'needs_review'] as const;

const Unfinished = z.array(z.object({ id: z.uuid(), status: z.enum(UNFINISHED), version: z.number().int() }));

export type TakenDown = {
  /** Their rows are gone; the photos in R2 wait for the commit. */
  deletedIds: string[];
  /** Still there for the messages and the orders about them, but off sale. */
  withdrawnIds: string[];
};

/** Drafts nobody has ever written about or bought; others have to stay for that. */
async function deleteDrafts(tx: Tx, draftIds: readonly string[]): Promise<string[]> {
  await deleteEmptyConversations(tx, draftIds);
  const free = await tx.listing.findMany({
    where: { id: { in: [...draftIds] }, conversations: { none: {} }, orderItems: { none: {} } },
    select: { id: true },
  });
  const ids = free.map(({ id }) => id);
  await tx.listing.deleteMany({ where: { id: { in: ids } } });
  return ids;
}

/**
 * Nothing of this seller stays on sale or on its way there (architecture.md
 * § 10.5). The listings are locked in the order of their ids, as everywhere. A
 * check that is still running finds its own row ended and its result is
 * thrown away. System context.
 */
export async function takeDownListings(tx: Tx, sellerId: string): Promise<TakenDown> {
  const listings = Unfinished.parse(
    await tx.$queryRaw`
      select id, status::text as status, version from public.listings
      where seller_id = ${sellerId}::uuid and status in ('draft', 'checking', 'active')
      order by id for update`,
  );
  if (listings.length === 0) return { deletedIds: [], withdrawnIds: [] };
  const drafts = listings.filter(({ status }) => status === 'draft').map(({ id }) => id);
  const deletedIds = drafts.length === 0 ? [] : await deleteDrafts(tx, drafts);
  const rest = listings.filter(({ id }) => !deletedIds.includes(id));
  for (const listing of rest) {
    if (!(await transitionListing(tx, { listing, to: 'withdrawn', actor: 'system' }))) {
      throw new Error('a locked listing could not be withdrawn');
    }
  }
  const withdrawnIds = rest.map(({ id }) => id);
  await tx.aiCheck.updateMany({
    where: { listingId: { in: withdrawnIds }, status: { in: [...UNFINISHED_CHECKS] } },
    data: { status: 'failed', completedAt: new Date() },
  });
  return { deletedIds, withdrawnIds };
}
