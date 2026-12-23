import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { lockAsParticipant } from './participants.ts';

/** What the other side is told; null when there was nothing left to read. */
export type ReadMark = { counterpartId: string; readAt: Date | null };

/** `POST /conversations/{id}/read`: incoming messages up to and including `lastMessageId`. */
export async function markRead(
  tx: Tx,
  userId: string,
  conversationId: string,
  lastMessageId: string,
): Promise<ReadMark> {
  const counterpartId = await lockAsParticipant(tx, userId, conversationId);
  const last = await tx.message.findFirst({
    where: { id: lastMessageId, conversationId },
    select: { id: true },
  });
  if (!last) throw new ApiError(404, 'not_found');
  const readAt = new Date();
  const { count } = await tx.message.updateMany({
    where: { conversationId, senderId: { not: userId }, readAt: null, id: { lte: last.id } },
    data: { readAt },
  });
  if (count === 0) return { counterpartId, readAt: null };
  await tx.conversation.updateMany({
    where: { id: conversationId, buyerId: userId },
    data: { buyerLastReadAt: readAt },
  });
  await tx.conversation.updateMany({
    where: { id: conversationId, sellerId: userId },
    data: { sellerLastReadAt: readAt },
  });
  return { counterpartId, readAt };
}
