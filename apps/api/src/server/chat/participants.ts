import { z } from 'zod';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';

const Participants = z.object({ buyerId: z.uuid(), sellerId: z.uuid() });

/** The other one of the two. */
export function counterpartOf({ buyerId, sellerId }: z.infer<typeof Participants>, userId: string): string {
  return userId === buyerId ? sellerId : buyerId;
}

/** 404 unless the caller is one of the two people of the conversation; returns the other one. */
export async function assertParticipant(tx: Tx, userId: string, conversationId: string): Promise<string> {
  const conversation = await tx.conversation.findFirst({
    where: { id: conversationId, OR: [{ buyerId: userId }, { sellerId: userId }] },
    select: { buyerId: true, sellerId: true },
  });
  if (!conversation) throw new ApiError(404, 'not_found');
  return counterpartOf(conversation, userId);
}

/**
 * The same with the conversation locked until the end of the transaction:
 * messages get their ids one after another, in the order they are committed.
 * Otherwise a client asking for everything `after` an id could miss one that
 * was numbered earlier and committed later.
 */
export async function lockAsParticipant(tx: Tx, userId: string, conversationId: string): Promise<string> {
  const rows = z.array(Participants).parse(
    await tx.$queryRaw`
      select buyer_id as "buyerId", seller_id as "sellerId" from public.conversations
      where id = ${conversationId}::uuid and ${userId}::uuid in (buyer_id, seller_id) for update`,
  );
  const [conversation] = rows;
  if (!conversation) throw new ApiError(404, 'not_found');
  return counterpartOf(conversation, userId);
}
