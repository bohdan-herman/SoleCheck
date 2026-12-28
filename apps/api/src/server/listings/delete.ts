import { isDeletableListing } from '@solecheck/domain';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { lockOwnListing } from './own-listing.ts';

/** Something that must outlive the listing (an order, a conversation with messages) points to it. */
function isReferenced(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
}

/**
 * Chats somebody opened and never wrote in. They are locked first, as sending
 * a message does (chat/participants.ts): a first message on its way is either
 * committed before the second statement looks, or finds no conversation.
 */
export async function deleteEmptyConversations(tx: Tx, listingIds: readonly string[]): Promise<void> {
  await tx.$queryRaw`
    select 1 from public.conversations 
    where listing_id = any(${[...listingIds]}::uuid[]) order by id for update`;
  await tx.conversation.deleteMany({
    where: { listingId: { in: [...listingIds] }, lastMessageAt: null, messages: { none: {} } },
  });
}

/**
 * `DELETE /listings/{id}`: rows of photos and checks go with the listing; the
 * caller removes the R2 objects once this has committed.
 */
export async function deleteListing(tx: Tx, sellerId: string, listingId: string): Promise<void> {
  const listing = await lockOwnListing(tx, sellerId, listingId);
  if (!isDeletableListing(listing.status)) throw new ApiError(409, 'invalid_state');
  await deleteEmptyConversations(tx, [listing.id]);
  try {
    await tx.listing.delete({ where: { id: listing.id }, select: { id: true } });
  } catch (error) {
    if (isReferenced(error)) throw new ApiError(409, 'invalid_state');
    throw error;
  }
}
