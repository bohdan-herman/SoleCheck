import type { Message } from '@solecheck/contracts';
import { deliverBadges, quietly, type Delivery } from '../notify/delivery.ts';

/** Telling both people of a conversation what has happened in it (architecture.md § 11.2). */

/** A new message, to every device of the recipient and to the sender's other ones. */
export function announceMessage(delivery: Delivery, message: Message, recipientId: string): Promise<void> {
  return quietly('message.created', async () => {
    const event = { type: 'message.created', data: message } as const;
    const [reached] = await Promise.all([
      delivery.hub.deliver(recipientId, [event]),
      delivery.hub.deliver(message.senderId, [event]),
    ]);
    if (reached > 0) await deliverBadges(delivery, recipientId);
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
