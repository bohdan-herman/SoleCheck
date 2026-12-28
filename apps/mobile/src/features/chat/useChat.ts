import type { Conversation, Message } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import { useCallback, useMemo, useRef } from 'react';
import {
  fetchBadges,
  fetchConversation,
  fetchConversations,
  fetchMessages,
  markConversationRead,
  sendMessage,
} from '../../api/chat';
import { ApiError } from '../../api/client';
import { errorNotice } from '../../api/error-notice';
import { useSession } from '../../auth/session';
import { usePushPrompt } from '../../push/usePushPrompt';
import { useRealtimeStatus } from '../../realtime/status';
import { useOutbox, type OutgoingMessage } from '../../state/outbox';
import { useToast } from '../../ui/Toast';
import { visitorKey } from '../listing-detail/useListing';
import {
  badgesKey,
  chatCache,
  conversationKey,
  conversationsKey,
  conversationsOf,
  keepNewer,
  me,
  messagesKey,
  messagesOf,
  type ChatCache,
  type MessagesData,
} from './cache';

export function useChatCache(): ChatCache {
  const client = useQueryClient();
  const { state } = useSession();
  const visitor = visitorKey(state);
  return useMemo(() => chatCache(client, visitor), [client, visitor]);
}

export function useBadgesQuery() {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: badgesKey(visitorKey(state)),
    queryFn: () => withToken(fetchBadges),
    enabled: state.status === 'signedIn',
  });
}

export function useBadges() {
  return useBadgesQuery().data;
}

export function useConversations() {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: conversationsKey(visitorKey(state)),
    queryFn: ({ pageParam }) => withToken((token) => fetchConversations(token, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: state.status === 'signedIn',
  });
  return { query, conversations: conversationsOf(query.data) };
}

export function useConversation(id: string) {
  const { state, withToken } = useSession();
  const chat = useChatCache();
  const query = useQuery({
    queryKey: conversationKey(id, visitorKey(state)),
    queryFn: () => withToken((token) => fetchConversation(token, id)),
    // The list already has it: the header need not wait.
    placeholderData: () => chat.cached(id),
    enabled: state.status === 'signedIn',
  });
  const unavailable = query.error instanceof ApiError && query.error.status === 404;
  return { query, unavailable };
}

/** Opening a conversation asks for its current state; a photo out of it (`false`) makes do with what is here. */
export function useMessages(id: string, refetchOnMount: 'always' | false = 'always') {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: messagesKey(id, visitorKey(state)),
    queryFn: ({ pageParam }) => withToken((token) => fetchMessages(token, id, { cursor: pageParam })),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: state.status === 'signedIn',
    refetchOnMount,
    // Back online, the WebSocket catches up (realtime/events.ts).
    refetchOnReconnect: false,
    structuralSharing: (shown, loaded) =>
      keepNewer(shown as MessagesData | undefined, loaded as MessagesData),
  });
  const messages = useMemo(() => messagesOf(query.data), [query.data]);
  return { query, messages };
}

const TOO_FAST = 'Posíláte zprávy příliš rychle. Chvíli počkejte.';

function sendErrorText(error: unknown): string {
  return error instanceof ApiError && error.code === 'rate_limited' ? TOO_FAST : errorNotice(error).text;
}

export type NewMessage = Pick<OutgoingMessage, 'body' | 'photo'>;

/** Sending: the message is on screen at once, and a retry sends it under the same id. */
export function useSending(conversation: Conversation) {
  const { withToken } = useSession();
  const chat = useChatCache();
  const toast = useToast();
  const askAboutPush = usePushPrompt();
  const { put, settle } = useOutbox.getState();
  /** One after another, so that they arrive in the order they were written. */
  const queue = useRef(Promise.resolve());

  const deliver = async (message: OutgoingMessage) => {
    const { conversationId, clientMessageId, body, photo } = message;
    try {
      const sent = await withToken((token) =>
        sendMessage(token, conversationId, {
          clientMessageId,
          ...(body === null ? {} : { body }),
          ...(photo === null ? {} : { imageKey: photo.imageKey }),
        }),
      );
      chat.addMessage(sent);
      settle(message);
      void askAboutPush('chat');
    } catch (error) {
      put({ ...message, phase: 'failed' });
      toast(sendErrorText(error));
    }
  };
  const enqueue = (message: OutgoingMessage) => {
    put(message);
    queue.current = queue.current.then(() => deliver(message));
  };

  return {
    send: (message: NewMessage) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      enqueue({
        ...message,
        clientMessageId: randomUUID(),
        conversationId: conversation.id,
        senderId: me(conversation).id,
        createdAt: new Date().toISOString(),
        phase: 'sending',
      });
    },
    retry: (message: OutgoingMessage) => {
      enqueue({ ...message, phase: 'sending' });
    },
  };
}

/** Tells the server that everything up to the newest message has been seen. */
export function useMarkRead(conversation: Conversation | undefined, messages: readonly Message[]) {
  const { withToken } = useSession();
  const chat = useChatCache();
  const myId = conversation && me(conversation).id;
  const newest = messages.find(({ senderId, readAt }) => senderId !== myId && readAt === null);
  const id = newest?.id;
  const conversationId = conversation?.id;
  return useCallback(() => {
    if (id === undefined || conversationId === undefined || myId === undefined) return;
    const now = new Date().toISOString();
    withToken((token) => markConversationRead(token, conversationId, id))
      .then(() => {
        chat.markRead(conversationId, myId, id, now);
        // Otherwise the new numbers come by themselves.
        if (!useRealtimeStatus.getState().connected) chat.reloadBadges();
      })
      .catch(() => {
        // Nothing to tell the reader: the next message or the next visit marks it.
      });
  }, [chat, conversationId, id, myId, withToken]);
}
