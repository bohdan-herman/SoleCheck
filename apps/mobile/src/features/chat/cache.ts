import type {
  Badges,
  Conversation,
  ConversationPage,
  ListingStatus,
  Message,
  MessagePage,
} from '@solecheck/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

/**
 * The chat as React Query holds it, and how a message, a tick or an event
 * changes it. Ids are UUIDv7 given out in the order of the messages, so
 * comparing two of them tells which message is newer.
 */
export type MessagesData = InfiniteData<MessagePage, string | null>;
type ConversationsData = InfiniteData<ConversationPage, string | null>;

export const CONVERSATION = 'conversation';
export const MESSAGES = 'messages';

export const conversationsKey = (visitor: string) => ['conversations', visitor] as const;
export const conversationKey = (id: string, visitor: string) => [CONVERSATION, visitor, id] as const;
export const messagesKey = (id: string, visitor: string) => [MESSAGES, visitor, id] as const;
export const badgesKey = (visitor: string) => ['badges', visitor] as const;

/** Whoever is signed in here, as their conversations know them. */
export function me(conversation: Conversation): Conversation['buyer'] {
  return conversation[conversation.myRole];
}

export function counterpart({ myRole, buyer, seller }: Conversation): Conversation['buyer'] {
  return myRole === 'buyer' ? seller : buyer;
}

/** Newest first and each only once: pages overlap when something has arrived between them. */
export function messagesOf(data: MessagesData | undefined): Message[] {
  const byId = new Map<string, Message>();
  for (const { items } of data?.pages ?? []) {
    for (const message of items) if (!byId.has(message.id)) byId.set(message.id, message);
  }
  return [...byId.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
}

/** The conversations with the newest message first. */
export function conversationsOf(data: ConversationsData | undefined): Conversation[] {
  const byId = new Map<string, Conversation>();
  for (const { items } of data?.pages ?? []) {
    for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  }
  const latest = ({ lastMessageAt, createdAt }: Conversation) => Date.parse(lastMessageAt ?? createdAt);
  return [...byId.values()].sort((a, b) => latest(b) - latest(a));
}

/** Known messages are replaced, new ones join the newest page. */
export function mergeMessages(data: MessagesData, incoming: readonly Message[]): MessagesData {
  const fresh = new Map(incoming.map((message) => [message.id, message]));
  const pages = data.pages.map((page) => ({
    ...page,
    items: page.items.map((message) => {
      const replacement = fresh.get(message.id);
      fresh.delete(message.id);
      return replacement ?? message;
    }),
  }));
  const [first, ...rest] = pages;
  if (!first || fresh.size === 0) return { ...data, pages };
  return { ...data, pages: [{ ...first, items: [...fresh.values(), ...first.items] }, ...rest] };
}

/**
 * A reload may have been answered before a message that has come over the
 * WebSocket meanwhile: what is newer than the answer stays.
 */
export function keepNewer(shown: MessagesData | undefined, loaded: MessagesData): MessagesData {
  const newest = messagesOf(loaded)[0];
  const newer = messagesOf(shown).filter(({ id }) => newest === undefined || id > newest.id);
  return newer.length === 0 ? loaded : mergeMessages(loaded, newer);
}

/** The cached chat of one person. */
export function chatCache(client: QueryClient, visitor: string) {
  const patchMessages = (id: string, change: (message: Message) => Message) => {
    client.setQueryData<MessagesData>(
      messagesKey(id, visitor),
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({ ...page, items: page.items.map(change) })),
        },
    );
  };

  const cached = (id: string): Conversation | undefined =>
    client.getQueryData<Conversation>(conversationKey(id, visitor)) ??
    conversationsOf(client.getQueryData<ConversationsData>(conversationsKey(visitor))).find(
      (item) => item.id === id,
    );

  const patchConversation = (id: string, change: (conversation: Conversation) => Conversation) => {
    client.setQueryData<Conversation>(conversationKey(id, visitor), (item) => item && change(item));
    client.setQueryData<ConversationsData>(
      conversationsKey(visitor),
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((item) => (item.id === id ? change(item) : item)),
          })),
        },
    );
  };

  const isListed = (id: string) =>
    conversationsOf(client.getQueryData<ConversationsData>(conversationsKey(visitor))).some(
      (item) => item.id === id,
    );

  const reloadConversations = () => client.invalidateQueries({ queryKey: conversationsKey(visitor) });

  const merge = (id: string, messages: readonly Message[]) => {
    client.setQueryData<MessagesData>(
      messagesKey(id, visitor),
      (data) => data && mergeMessages(data, messages),
    );
  };

  return {
    cached,
    mergeMessages: merge,

    /** A message sent or received; the same one may come both ways and counts once. */
    addMessage(message: Message) {
      const { conversationId: id } = message;
      merge(id, [message]);
      patchConversation(id, (conversation) => {
        const { lastMessage, unreadCount } = conversation;
        if (lastMessage && lastMessage.id >= message.id) return conversation;
        const isIncoming = message.senderId !== me(conversation).id;
        return {
          ...conversation,
          lastMessage: message,
          lastMessageAt: message.createdAt,
          unreadCount: isIncoming ? unreadCount + 1 : unreadCount,
        };
      });
      // The first message of a conversation puts it on the list.
      if (!isListed(id)) void reloadConversations();
    },

    /** `readerId` has read everything the other person wrote up to `lastMessageId`. */
    markRead(id: string, readerId: string, lastMessageId: string, readAt: string) {
      const read = (message: Message): Message =>
        message.senderId !== readerId && message.readAt === null && message.id <= lastMessageId
          ? { ...message, readAt }
          : message;
      patchMessages(id, read);
      patchConversation(id, (conversation) => {
        const { lastMessage } = conversation;
        const isMine = me(conversation).id === readerId;
        const isAll = lastMessage === null || lastMessage.id <= lastMessageId;
        return {
          ...conversation,
          lastMessage: lastMessage && read(lastMessage),
          ...(isMine && isAll ? { unreadCount: 0 } : {}),
        };
      });
      // How many are left unread only the server knows.
      const conversation = cached(id);
      if (conversation?.unreadCount && me(conversation).id === readerId) void reloadConversations();
    },

    hideMessage(id: string, messageId: string) {
      const hide = (message: Message): Message =>
        message.id === messageId ? { ...message, body: null, imageUrl: null, isHidden: true } : message;
      patchMessages(id, hide);
      patchConversation(id, (conversation) => ({
        ...conversation,
        lastMessage: conversation.lastMessage && hide(conversation.lastMessage),
      }));
    },

    markReported(id: string, messageId: string) {
      patchMessages(id, (message) =>
        message.id === messageId ? { ...message, reportedByMe: true } : message,
      );
    },

    setListingStatus(id: string, status: ListingStatus) {
      patchConversation(id, (conversation) => ({
        ...conversation,
        listing: { ...conversation.listing, status },
      }));
    },

    reloadBadges() {
      void client.invalidateQueries({ queryKey: badgesKey(visitor) });
    },

    setBadges(badges: Badges) {
      client.setQueryData<Badges>(badgesKey(visitor), badges);
    },
  };
}

export type ChatCache = ReturnType<typeof chatCache>;
