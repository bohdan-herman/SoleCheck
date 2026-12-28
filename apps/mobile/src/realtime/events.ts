import type { ServerEvent } from '@solecheck/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { fetchMessages } from '../api/chat';
import type { Session } from '../auth/session';
import {
  badgesKey,
  chatCache,
  CONVERSATION,
  conversationsKey,
  MESSAGES,
  messagesKey,
  messagesOf,
  type MessagesData,
} from '../features/chat/cache';
import { PAYMENT } from '../features/checkout/usePaymentStatus';
import { ORDER, ORDERS, ordersChanged } from '../features/orders/cache';
import { MY_LISTINGS } from '../features/sell/useSelling';
import { WALLET, walletChanged } from '../features/wallet/cache';
import { useOutbox } from '../state/outbox';

/**
 * Events are only hints (architecture.md § 11): they change what is cached or
 * have it asked for again, and nothing depends on their coming.
 */
export function applyEvent(client: QueryClient, visitor: string, event: ServerEvent): void {
  const chat = chatCache(client, visitor);
  switch (event.type) {
    case 'message.created':
      chat.addMessage(event.data);
      // Also when the answer to our own request has got lost.
      useOutbox.getState().settle(event.data);
      return;
    case 'message.read': {
      const { conversationId, readerId, lastMessageId, readAt } = event.data;
      chat.markRead(conversationId, readerId, lastMessageId, readAt);
      return;
    }
    case 'message.hidden':
      chat.hideMessage(event.data.conversationId, event.data.messageId);
      return;
    case 'conversation.updated':
      chat.setListingStatus(event.data.conversationId, event.data.listingStatus);
      return;
    case 'badges':
      chat.setBadges(event.data);
      return;
    case 'ai_check.updated': {
      const { listingId } = event.data;
      void client.invalidateQueries({ queryKey: ['listing', listingId] });
      void client.invalidateQueries({ queryKey: ['ai-checks', listingId] });
      void client.invalidateQueries({ queryKey: [MY_LISTINGS] });
      return;
    }
    case 'order.updated':
      void client.invalidateQueries({ queryKey: [PAYMENT] });
      ordersChanged(client);
      return;
    case 'payout.updated':
      walletChanged(client);
      return;
    // The connection's own business.
    case 'hello':
    case 'pong':
    case 'error':
      return;
  }
}

type WithToken = Session['withToken'];

async function catchUpMessages(client: QueryClient, visitor: string, withToken: WithToken, id: string) {
  const chat = chatCache(client, visitor);
  let after = messagesOf(client.getQueryData<MessagesData>(messagesKey(id, visitor)))[0]?.id;
  let isMore = after !== undefined;
  while (isMore) {
    const page = await withToken((token) => fetchMessages(token, id, { ...(after ? { after } : {}) }));
    chat.mergeMessages(id, page.items);
    after = page.items.at(-1)?.id ?? after;
    isMore = page.nextCursor !== null;
  }
  // Ticks and hidden messages are changes of older ones, which `after` does not bring.
  chat.mergeMessages(id, (await withToken((token) => fetchMessages(token, id))).items);
}

/** After every (re)connection: what has happened while nobody could tell us. */
export async function catchUp(client: QueryClient, visitor: string, withToken: WithToken): Promise<void> {
  const open = client.getQueryCache().findAll({ queryKey: [MESSAGES, visitor], type: 'active' });
  const conversations = open.map(({ queryKey }) => String(queryKey[2]));
  await Promise.allSettled([
    client.invalidateQueries({ queryKey: conversationsKey(visitor) }),
    client.invalidateQueries({ queryKey: [CONVERSATION, visitor] }),
    client.invalidateQueries({ queryKey: badgesKey(visitor) }),
    client.invalidateQueries({ queryKey: [ORDERS] }),
    client.invalidateQueries({ queryKey: [ORDER] }),
    client.invalidateQueries({ queryKey: [WALLET] }),
    client.invalidateQueries({ queryKey: [MESSAGES, visitor], type: 'inactive' }),
    // A failure here is another lost connection: the next one starts over.
    ...conversations.map((id) => catchUpMessages(client, visitor, withToken, id)),
  ]);
}
