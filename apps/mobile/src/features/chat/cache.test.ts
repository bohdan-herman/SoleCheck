import { describe, expect, it } from '@jest/globals';
import type { Conversation, Message } from '@solecheck/contracts';
import { ME } from '../../test/api';
import { conversation, message, mine, SELLER } from '../../test/chat';
import { createTestQueryClient } from '../../test/render';
import {
  chatCache,
  conversationsKey,
  conversationsOf,
  keepNewer,
  mergeMessages,
  messagesKey,
  messagesOf,
  type MessagesData,
} from './cache';

const data = (...pages: Message[][]): MessagesData => ({
  pages: pages.map((items) => ({ items, nextCursor: null })),
  pageParams: pages.map(() => null),
});
const ids = (loaded: MessagesData | undefined) => messagesOf(loaded).map(({ id }) => id);
const READ_AT = '2026-12-22T11:00:00.000Z';

describe('messages', () => {
  it('are merged by id, newest first and each once', () => {
    const shown = data([message(3), message(2)], [message(2), message(1)]);
    const merged = mergeMessages(shown, [message(5), message(4), mine(2, { readAt: READ_AT })]);
    expect(ids(merged)).toEqual([5, 4, 3, 2, 1].map((n) => message(n).id));
    expect(messagesOf(merged)[3]?.readAt).toBe(READ_AT);
  });

  it('that came during a reload survive it; older ones do not come back', () => {
    const loaded = data([message(3), message(2)]);
    expect(ids(keepNewer(data([message(4), message(3), message(1)]), loaded))).toEqual(
      [4, 3, 2].map((n) => message(n).id),
    );
    expect(keepNewer(data([message(2)]), loaded)).toBe(loaded);
    expect(keepNewer(undefined, loaded)).toBe(loaded);
  });
});

function cached(initial: Conversation, ...messages: Message[]) {
  const client = createTestQueryClient();
  client.setQueryData(conversationsKey('v'), {
    pages: [{ items: [initial], nextCursor: null }],
    pageParams: [null],
  });
  client.setQueryData(messagesKey(initial.id, 'v'), data(messages));
  return {
    chat: chatCache(client, 'v'),
    row: () => conversationsOf(client.getQueryData(conversationsKey('v')))[0],
    messages: () => messagesOf(client.getQueryData(messagesKey(initial.id, 'v'))),
  };
}

describe('a conversation', () => {
  it('counts an incoming message once and shows it on the list', () => {
    const { chat, row } = cached(conversation());
    chat.addMessage(message(1));
    chat.addMessage(message(1));
    expect(row()).toMatchObject({ unreadCount: 1, lastMessage: { id: message(1).id } });
    chat.addMessage(mine(2));
    expect(row()).toMatchObject({ unreadCount: 1, lastMessage: { id: message(2).id } });
  });

  it('marks as read only what the other person wrote', () => {
    const { chat, row, messages } = cached(
      conversation({ unreadCount: 1, lastMessage: message(2) }),
      message(2),
      mine(1),
    );
    chat.markRead(conversation().id, ME.id, message(2).id, READ_AT);
    expect(messages().map(({ readAt }) => readAt)).toEqual([READ_AT, null]);
    expect(row()).toMatchObject({ unreadCount: 0, lastMessage: { readAt: READ_AT } });
    chat.markRead(conversation().id, SELLER.id, message(2).id, READ_AT);
    expect(messages().map(({ readAt }) => readAt)).toEqual([READ_AT, READ_AT]);
  });

  it('forgets the text and the photo of a hidden message', () => {
    const { chat, row, messages } = cached(
      conversation({ lastMessage: message(1) }),
      message(1, { imageUrl: 'https://api.example.test/x' }),
    );
    chat.hideMessage(conversation().id, message(1).id);
    const hidden = { body: null, imageUrl: null, isHidden: true };
    expect(messages()[0]).toMatchObject(hidden);
    expect(row()?.lastMessage).toMatchObject(hidden);
  });
});
