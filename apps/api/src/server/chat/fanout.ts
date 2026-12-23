import type { Message } from '@solecheck/contracts';
import { withSystemContext } from '../db/request-context.ts';
import { deliverBadges, quietly, type Delivery } from '../notify/delivery.ts';
import { enqueueNotification } from '../notify/job.ts';

/** Telling both people of a conversation what has happened in it (architecture.md § 11.2). */

/**
 * A new message, to every device of the recipient and to the sender's other
 * ones. A push goes out only if none of the recipient's devices is connected.
 */
export function announceMessage(delivery: Delivery, message: Message, recipientId: string): Promise<void> {
  return quietly('message.created', async () => {
    const event = { type: 'message.created', data: message } as const;
    const [reached] = await Promise.all([
      delivery.hub.deliver(recipientId, [event]),
      delivery.hub.deliver(message.senderId, [event]),
    ]);
    if (reached > 0) await deliverBadges(delivery, recipientId);
    else await enqueueNotification(delivery.queue, { kind: 'message', messageId: message.id, recipientId });
  });
}

type Read = {
  conversationId: string;
  readerId: string;
  counterpartId: string;
  lastMessageId: string;
  readAt: Date;
};

/** Read up to a message: ticks for the sender, and the reader's other devices stop showing it as new. */
export function announceRead(
  delivery: Delivery,
  { conversationId, readerId, counterpartId, lastMessageId, readAt }: Read,
): Promise<void> {
  return quietly('message.read', async () => {
    const event = {
      type: 'message.read',
      data: { conversationId, readerId, lastMessageId, readAt: readAt.toISOString() },
    } as const;
    const [reached] = await Promise.all([
      delivery.hub.deliver(readerId, [event]),
      delivery.hub.deliver(counterpartId, [event]),
    ]);
    if (reached > 0) await deliverBadges(delivery, readerId);
  });
}

/** An admin has hidden a message: it disappears at once from every open screen of both people. */
export function announceHidden(
  delivery: Delivery,
  hidden: { conversationId: string; messageId: string },
): Promise<void> {
  return quietly('message.hidden', async () => {
    const people = await withSystemContext(delivery.prisma, (tx) =>
      tx.conversation.findUnique({
        where: { id: hidden.conversationId },
        select: { buyerId: true, sellerId: true },
      }),
    );
    if (!people) return;
    const event = { type: 'message.hidden', data: hidden } as const;
    await Promise.all(
      [people.buyerId, people.sellerId].map((userId) => delivery.hub.deliver(userId, [event])),
    );
  });
}
