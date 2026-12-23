import type { Conversation, Message, SendMessageInput } from '@solecheck/contracts';
import { API_BASE, apiError, json, ME, noContent, type FetchMock } from './api';

const id = (kind: number, n: number) =>
  `0193f0a0-0000-7000-9${String(kind).padStart(3, '0')}-${String(n).padStart(12, '0')}`;

export const SELLER = { id: id(1, 1), name: 'Petr Svoboda', memberSinceYear: 2026 };
export const TICKET = 'one-time ticket';

/** `ME` buys from Petr Svoboda. */
export function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: id(2, 1),
    listing: {
      id: id(3, 1),
      title: 'Jordan Air Jordan 1 High',
      sizeEu: 43,
      priceCzk: 5890,
      status: 'active',
      isReserved: false,
      thumbUrl: null,
      aiConditionScore: 9,
    },
    buyer: { id: ME.id, name: ME.name, memberSinceYear: 2026 },
    seller: SELLER,
    myRole: 'buyer',
    lastMessage: null,
    lastMessageAt: null,
    unreadCount: 0,
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

/** The n-th message, one a minute; a higher number is a newer one. By default it is the seller's. */
export function message(n: number, overrides: Partial<Message> = {}): Message {
  return {
    id: id(4, n),
    conversationId: conversation().id,
    senderId: SELLER.id,
    clientMessageId: id(5, n),
    body: `zpráva ${n}`,
    imageUrl: null,
    readAt: null,
    isHidden: false,
    createdAt: new Date(Date.UTC(2026, 11, 22, 10, n)).toISOString(),
    ...overrides,
  };
}

export const mine = (n: number, overrides: Partial<Message> = {}) =>
  message(n, { senderId: ME.id, ...overrides });

const NO_BADGES = {
  unreadConversations: 0,
  salesToShip: 0,
  ordersInTransit: 0,
  activeListings: 0,
  pendingAiChecks: 0,
  adminQueues: null,
};

type Answer = Response | Error;

/**
 * The chat of the API with one conversation in memory. `next` answers the next
 * matching request instead, or fails it with an error (a lost connection).
 */
export function chatServer(
  fetchMock: FetchMock,
  initial: { conversation?: Conversation; messages?: Message[]; pageSize?: number } = {},
) {
  const { pageSize = 20 } = initial;
  const server = {
    conversation: initial.conversation ?? conversation(),
    messages: initial.messages ?? [],
    listed: true,
    badges: { ...NO_BADGES },
  };
  const requests: { line: string; body: unknown }[] = [];
  const queued = new Map<string, Answer>();
  const base = `/conversations/${server.conversation.id}`;

  const listMessages = (params: URLSearchParams): Response => {
    const after = params.get('after');
    const cursor = params.get('cursor');
    const all = [...server.messages].sort((a, b) => (a.id < b.id ? 1 : -1));
    const rest = after
      ? all.filter((item) => item.id > after).reverse()
      : all.filter((item) => cursor === null || item.id < cursor);
    const items = rest.slice(0, pageSize);
    return json(200, { items, nextCursor: rest.length > pageSize ? (items.at(-1)?.id ?? null) : null });
  };

  const send = (input: SendMessageInput): Response => {
    const known = server.messages.find(({ clientMessageId }) => clientMessageId === input.clientMessageId);
    if (known) return json(200, known);
    const created = mine(server.messages.length + 1, {
      clientMessageId: input.clientMessageId,
      body: input.body ?? null,
      imageUrl: input.imageKey === undefined ? null : `${API_BASE}/api/v1/media/chat-photo`,
      createdAt: new Date().toISOString(),
    });
    server.messages.push(created);
    return json(201, created);
  };

  const answer = (line: string, params: URLSearchParams, body: unknown): Response => {
    switch (line) {
      case 'GET /me':
        return json(200, ME);
      case 'GET /me/badges':
        return json(200, server.badges);
      case 'POST /realtime/ticket':
        return json(200, {
          ticket: TICKET,
          url: 'wss://api.example.test/api/v1/realtime',
          expiresAt: '2026-12-22T12:00:00.000Z',
        });
      case 'GET /conversations':
        return json(200, { items: server.listed ? [server.conversation] : [], nextCursor: null });
      case 'POST /conversations':
        return json(201, server.conversation);
      case `GET ${base}`:
        return json(200, server.conversation);
      case `GET ${base}/messages`:
        return listMessages(params);
      case `POST ${base}/messages`:
        return send(body as SendMessageInput);
      case `POST ${base}/images`:
        return json(201, { imageKey: 'chat/key.jpg', imageUrl: `${API_BASE}/api/v1/media/chat-photo` });
      case `POST ${base}/read`:
        return noContent();
      default:
        return apiError(404, 'not_found');
    }
  };

  fetchMock.mockImplementation((input, init) => {
    const url = new URL(input as string);
    const line = `${init?.method ?? 'GET'} ${url.pathname.replace('/api/v1', '')}`;
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ line: `${line}${url.search}`, body });
    const special = queued.get(line);
    queued.delete(line);
    if (special instanceof Error) return Promise.reject(special);
    return Promise.resolve(special ?? answer(line, url.searchParams, body));
  });

  return {
    server,
    base,
    next: (line: string, response: Answer) => {
      queued.set(line, response);
    },
    /** What has been asked for so far with this beginning. */
    sent: (prefix: string) => requests.filter(({ line }) => line.startsWith(prefix)),
    forget: () => {
      requests.length = 0;
    },
  };
}
