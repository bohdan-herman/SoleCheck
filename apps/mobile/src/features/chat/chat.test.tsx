import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SendMessageInput } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { setStringAsync } from 'expo-clipboard';
import * as Network from 'expo-network';
import type * as React from 'react';
import { AppState } from 'react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { capturePhoto } from '../../media/capture';
import { RealtimeConnection } from '../../realtime/RealtimeConnection';
import { useCart } from '../../state/cart';
import { useOutbox } from '../../state/outbox';
import { API_BASE, apiError, installFetch, json, ME, type FetchMock } from '../../test/api';
import { cartItem, resetCart } from '../../test/cart';
import { chatServer, conversation, message, mine, SELLER, TICKET } from '../../test/chat';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { menuItems, pressMenu, spyOnMenu } from '../../test/selling';
import { FakeSocket } from '../../test/socket';
import { ChatPhotoScreen } from './ChatPhotoScreen';
import { ChatScreen } from './ChatScreen';
import { ConversationList } from './ConversationList';
import { OpenChatScreen } from './OpenChatScreen';
import { ReportSheet } from './ReportSheet';

let mockRouter: MockRouter & { navigate: jest.Mock };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof React>('react');
  return {
    useRouter: () => mockRouter,
    // Always in focus: the effect runs again when it changes, as the real one does.
    useFocusEffect: function useFocusEffect(effect: () => undefined) {
      useEffect(effect, [effect]);
    },
  };
});
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('../../media/capture', () => ({ capturePhoto: jest.fn() }));
jest.mock('../../media/compress', () => ({
  preparePhoto: (photo: { uri: string }) => Promise.resolve({ uri: photo.uri, full: 'AQID', thumb: 'AQID' }),
}));

/** React Query tells the screens in the next task. */
const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

let fetchMock: FetchMock;
let menu: ReturnType<typeof spyOnMenu>;
const network = jest.spyOn(Network, 'useNetworkState');
const CHAT = conversation();
let changeAppState: (state: string) => void;

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  await resetCart();
  FakeSocket.install();
  useOutbox.setState({ messages: [] });
  mockRouter = { ...createMockRouter(), navigate: jest.fn() };
  network.mockReturnValue({ isConnected: true, isInternetReachable: true });
  fetchMock = installFetch();
  menu = spyOnMenu();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    changeAppState = listener as typeof changeAppState;
    return { remove: () => undefined };
  });
  await saveToken('token-1');
});
afterEach(async () => {
  // What is still on its way arrives before the screen goes.
  await act(nextTask);
  fetchMock.mockReset();
});

const appears = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });
const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const bubble = (key: string) => within(screen.getByTestId(`message-${key}`));

type Setup = Parameters<typeof chatServer>[1];

async function openChat(setup: Setup = {}) {
  const api = chatServer(fetchMock, setup);
  const view = await renderWithProviders(
    <>
      <RealtimeConnection />
      <ChatScreen conversationId={CHAT.id} />
    </>,
  );
  await appears('composer');
  await waitFor(() => {
    expect(screen.queryByTestId('chat-loading')).toBeNull();
  });
  return { ...api, view };
}

/** The phone is connected to the WebSocket. */
async function connected() {
  await waitFor(() => {
    expect(FakeSocket.opened.length).toBeGreaterThan(0);
  });
  await act(async () => {
    FakeSocket.last().hello();
    await nextTask();
  });
}

const receive = (event: Parameters<FakeSocket['receive']>[0]) =>
  act(async () => {
    FakeSocket.last().receive(event);
    await nextTask();
  });

async function write(text: string) {
  await fireEvent.changeText(screen.getByTestId('composer-text'), text);
  await press('composer-send');
}

describe('M2 Chat', () => {
  it('shows the pair, the days and how far my messages have got', async () => {
    await openChat({
      messages: [message(1), mine(2, { readAt: '2026-12-22T10:05:00.000Z' }), mine(3)],
    });
    await appears(`message-${message(1).id}`);
    expect(screen.getByText('Petr Svoboda')).toBeOnTheScreen();
    expect(screen.getByTestId('chat-pair')).toHaveTextContent(/EU 43 · AI 9\/10 · 5\s890\sKč/);
    expect(bubble(mine(2).clientMessageId).getByText('Přečteno')).toBeOnTheScreen();
    expect(bubble(mine(3).clientMessageId).getByText('Odesláno')).toBeOnTheScreen();
    expect(bubble(message(1).id).queryByText('Odesláno')).toBeNull();
    // D2-12: nobody is told who is online or typing.
    expect(screen.queryByText(/online|píše/)).toBeNull();
  });

  it('shows a message at once, and once only when the server has it', async () => {
    const api = await openChat();
    await connected();
    expect(screen.getByTestId('chat-empty')).toBeOnTheScreen();
    expect(screen.getByTestId('composer-send')).toBeDisabled();
    let answer: (response: Response) => void = () => undefined;
    const usual = fetchMock.getMockImplementation();
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await write('  Dobrý den  ');
    expect(screen.getByText('Dobrý den')).toBeOnTheScreen();
    expect(screen.getByText('Odesílá se')).toBeOnTheScreen();
    expect(screen.getByTestId('composer-text')).toHaveProp('value', '');

    const [url, init] = fetchMock.mock.calls.at(-1) ?? [];
    const stored = (await usual?.(url ?? '', init)) ?? apiError(500, 'internal_error');
    const [sent] = api.server.messages;
    if (!sent) throw new Error('nothing was sent');
    expect(sent.body).toBe('Dobrý den');
    // The WebSocket is faster than the answer.
    await receive({ type: 'message.created', data: sent });
    expect(screen.getAllByText('Dobrý den')).toHaveLength(1);
    await act(async () => {
      answer(stored);
      await nextTask();
    });
    await waitFor(() => {
      expect(useOutbox.getState().messages).toEqual([]);
    });
    expect(screen.getAllByText('Dobrý den')).toHaveLength(1);
    expect(screen.getByText('Odesláno')).toBeOnTheScreen();
  });

  it('keeps an unsent message and sends it again under the same id', async () => {
    const api = await openChat();
    api.next(`POST ${api.base}/messages`, new Error('no network'));
    await write('Ahoj');
    await waitFor(() => {
      expect(screen.getByText('Neodesláno · Zkusit znovu')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByText('Neodesláno · Zkusit znovu'));
    await waitFor(() => {
      expect(screen.getByText('Odesláno')).toBeOnTheScreen();
    });
    const [first, second] = api.sent(`POST ${api.base}/messages`).map(({ body }) => body as SendMessageInput);
    expect(second).toEqual(first);
    expect(api.server.messages).toHaveLength(1);
    expect(screen.getAllByText('Ahoj')).toHaveLength(1);
  });

  it('says when messages go out too fast', async () => {
    const api = await openChat();
    api.next(`POST ${api.base}/messages`, apiError(429, 'rate_limited', { 'retry-after': '20' }));
    await write('Ahoj');
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Posíláte zprávy příliš rychle. Chvíli počkejte.',
      );
    });
  });

  it('shows new messages, ticks and hidden messages as they come, and marks them as read', async () => {
    const api = await openChat({ messages: [mine(1)] });
    await connected();
    await receive({ type: 'message.created', data: message(2) });
    expect(screen.getByText('zpráva 2')).toBeOnTheScreen();
    await waitFor(() => {
      expect(api.sent(`POST ${api.base}/read`).at(-1)?.body).toEqual({ lastMessageId: message(2).id });
    });
    await receive({
      type: 'message.read',
      data: {
        conversationId: CHAT.id,
        readerId: SELLER.id,
        lastMessageId: mine(1).id,
        readAt: '2026-12-22T11:00:00.000Z',
      },
    });
    expect(screen.getByText('Přečteno')).toBeOnTheScreen();
    await receive({ type: 'message.hidden', data: { conversationId: CHAT.id, messageId: message(2).id } });
    expect(screen.queryByText('zpráva 2')).toBeNull();
    expect(screen.getByText('Zpráva byla skryta moderátorem')).toBeOnTheScreen();
    await receive({
      type: 'conversation.updated',
      data: { conversationId: CHAT.id, listingStatus: 'sold' },
    });
    expect(screen.getByText('Prodáno')).toBeOnTheScreen();
    expect(screen.queryByTestId('chat-buy')).toBeNull();
  });

  // 4401: the server wants a new ticket, also from a session that goes on (SEC-010 in review-m8.md).
  it.each([1006, 4401])('catches up after a lost connection (%d), and stays signed in', async (code) => {
    const api = await openChat({ messages: [mine(1), message(2)], pageSize: 2 });
    await connected();
    await waitFor(() => {
      expect(screen.getByText('zpráva 2')).toBeOnTheScreen();
    });
    await act(async () => {
      FakeSocket.last().drop(code);
      await nextTask();
    });
    // Meanwhile three messages, more than a page, and a tick.
    api.server.messages = [
      mine(1, { readAt: '2026-12-22T11:00:00.000Z' }),
      message(2),
      message(3),
      message(4),
      message(5),
    ];
    api.forget();
    await waitFor(
      () => {
        expect(FakeSocket.opened).toHaveLength(2);
      },
      { timeout: 3_000 },
    );
    await connected();
    await waitFor(() => {
      for (const n of [2, 3, 4, 5]) expect(screen.getAllByText(`zpráva ${n}`)).toHaveLength(1);
    });
    const catching = api.sent(`GET ${api.base}/messages`).map(({ line }) => line.split('?')[1]);
    expect(catching.slice(0, 2)).toEqual([`after=${message(2).id}`, `after=${message(4).id}`]);
    expect(api.sent('GET /conversations?')).toEqual([]);
    expect(api.sent('GET /me/badges').length).toBeLessThanOrEqual(1);
    expect(memory.size).toBe(1);
  });

  it('says «Připojování…» only after 3 s without a connection, and sends even so', async () => {
    const api = await openChat();
    expect(screen.queryByTestId('chat-connecting')).toBeNull();
    await waitFor(
      () => {
        expect(screen.getByTestId('chat-connecting')).toBeOnTheScreen();
      },
      { timeout: 4_000 },
    );
    await write('Ahoj');
    await waitFor(() => {
      expect(screen.getByText('Odesláno')).toBeOnTheScreen();
    });
    expect(api.server.messages).toHaveLength(1);
    await connected();
    expect(screen.queryByTestId('chat-connecting')).toBeNull();
  });

  it('cannot be written to offline', async () => {
    network.mockReturnValue({ isConnected: false, isInternetReachable: false });
    useOutbox.setState({ messages: [] });
    chatServer(fetchMock);
    await renderWithProviders(<ChatScreen conversationId={CHAT.id} />);
    await waitFor(() => {
      expect(screen.getByText('Konverzace se načte, až budete online.')).toBeOnTheScreen();
    });
    expect(FakeSocket.opened).toHaveLength(0);
  });

  it('turns the composer off when the network goes away', async () => {
    const { view } = await openChat({ messages: [message(1)] });
    network.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await view.rerender(<ChatScreen conversationId={CHAT.id} />);
    await waitFor(() => {
      expect(screen.getByTestId('composer-text')).toHaveProp('placeholder', 'Jste offline');
    });
    expect(screen.getByTestId('composer-text')).toHaveProp('editable', false);
    expect(screen.getByTestId('composer-add')).toBeDisabled();
  });

  it('sends a photo once it is uploaded', async () => {
    jest.mocked(capturePhoto).mockResolvedValue({
      kind: 'picked',
      photo: { uri: 'file:///pair.jpg', width: 10, height: 10 },
    });
    const append = jest.spyOn(FormData.prototype, 'append').mockImplementation(() => undefined);
    const api = await openChat();
    api.next(`POST ${api.base}/images`, apiError(413, 'payload_too_large'));
    await press('composer-add');
    expect(menuItems(menu)).toEqual(['Vyfotit', 'Vybrat z galerie', 'Zrušit']);
    await act(async () => {
      pressMenu(menu, 'Vybrat z galerie');
      await nextTask();
    });
    await waitFor(() => {
      expect(screen.getByText('Fotka je příliš velká')).toBeOnTheScreen();
    });
    expect(screen.getByTestId('composer-send')).toBeDisabled();
    await press('composer-photo-retry');
    await waitFor(() => {
      expect(screen.getByTestId('composer-send')).toBeEnabled();
    });
    expect(append.mock.calls.map(([name]) => name)).toEqual(['full', 'full']);
    append.mockRestore();
    await press('composer-send');
    await waitFor(() => {
      expect(screen.getByText('Odesláno')).toBeOnTheScreen();
    });
    expect(api.sent(`POST ${api.base}/messages`)[0]?.body).toEqual({
      clientMessageId: expect.any(String),
      imageKey: 'chat/key.jpg',
    });
    expect(screen.queryByTestId('composer-photo')).toBeNull();
  });

  it('copies a text, but offers nothing about a hidden message', async () => {
    await openChat({ messages: [message(1), message(2, { body: null, isHidden: true })] });
    await appears(`message-${message(1).id}`);
    await fireEvent(screen.getByTestId(`message-${message(1).id}`), 'longPress');
    await act(() => {
      pressMenu(menu, 'Kopírovat');
    });
    expect(setStringAsync).toHaveBeenCalledWith('zpráva 1');
    menu.mockClear();
    await fireEvent(screen.getByTestId(`message-${message(2).id}`), 'longPress');
    expect(menu).not.toHaveBeenCalled();
  });

  it('offers no «Koupit» while somebody else is paying', async () => {
    const reserved = conversation({ listing: { ...CHAT.listing, isReserved: true } });
    const { view } = await openChat({ conversation: reserved });
    expect(screen.queryByTestId('chat-buy')).toBeNull();
    expect(screen.getByText('Rezervováno')).toBeOnTheScreen();
    await view.unmount();
    await useCart.getState().add(cartItem(1, { listingId: CHAT.listing.id }));
    await openChat({ conversation: reserved });
    expect(screen.getByTestId('chat-buy')).toBeOnTheScreen();
  });

  it('offers «Koupit» to the buyer of an active pair only', async () => {
    const { view } = await openChat();
    await press('chat-buy');
    await waitFor(() => {
      expect(mockRouter.dismissTo).toHaveBeenCalledWith('/cart');
    });
    expect(useCart.getState().items).toEqual([
      expect.objectContaining({ listingId: CHAT.listing.id, priceCzk: 5890, seller: expect.anything() }),
    ]);
    await view.unmount();
    await openChat({ conversation: conversation({ myRole: 'seller', buyer: SELLER, seller: CHAT.buyer }) });
    expect(screen.queryByTestId('chat-buy')).toBeNull();
    await press('chat-pair');
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/listing/[id]',
      params: { id: CHAT.listing.id },
    });
  });

  it("does not tell somebody else's conversation from one that does not exist", async () => {
    chatServer(fetchMock);
    await renderWithProviders(<ChatScreen conversationId="0193f0a0-0000-7000-8000-00000000dead" />);
    await appears('chat-unavailable');
    expect(screen.queryByTestId('composer')).toBeNull();
  });

  it('opens the photo of a message with the session', async () => {
    const photo = `${API_BASE}/api/v1/media/chat-photo`;
    chatServer(fetchMock, { messages: [message(1, { body: null, imageUrl: photo })] });
    await renderWithProviders(<ChatPhotoScreen conversationId={CHAT.id} messageId={message(1).id} />);
    await fireEvent(screen.getByTestId('chat-photo-area'), 'layout', {
      nativeEvent: { layout: { height: 600, width: 390 } },
    });
    await appears('chat-photo');
    expect(JSON.stringify(screen.getByTestId('chat-photo-image').props)).toContain('Bearer token-1');
  });
});

describe('copying', () => {
  it('says so when the clipboard refuses', async () => {
    jest.mocked(setStringAsync).mockRejectedValueOnce(new Error('clipboard is blocked'));
    await openChat({ messages: [message(1)] });
    await appears(`message-${message(1).id}`);
    await fireEvent(screen.getByTestId(`message-${message(1).id}`), 'longPress');
    await act(() => {
      pressMenu(menu, 'Kopírovat');
    });
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toBeOnTheScreen();
    });
  });
});

describe('M3 Nahlásit zprávu', () => {
  it('is offered for the other person’s messages only, and only once', async () => {
    await openChat({ messages: [message(1), mine(2), message(3, { reportedByMe: true })] });
    await appears(`message-${message(1).id}`);
    const itemsOf = async (key: string) => {
      await fireEvent(screen.getByTestId(`message-${key}`), 'longPress');
      return menuItems(menu);
    };
    expect(await itemsOf(mine(2).clientMessageId)).toEqual(['Kopírovat', 'Zrušit']);
    expect(await itemsOf(message(3).id)).toEqual(['Kopírovat', 'Zrušit']);
    expect(screen.getByText('Nahlášeno')).toBeOnTheScreen();
    expect(await itemsOf(message(1).id)).toEqual(['Kopírovat', 'Nahlásit zprávu', 'Zrušit']);
    await act(() => {
      pressMenu(menu, 'Nahlásit zprávu');
    });
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/chat/report',
      params: { conversationId: CHAT.id, messageId: message(1).id },
    });
  });

  it('quotes the message, needs a reason and says that it is done', async () => {
    const api = chatServer(fetchMock, { messages: [message(1)] });
    const line = `POST /messages/${message(1).id}/report`;
    await renderWithProviders(<ReportSheet conversationId={CHAT.id} messageId={message(1).id} />);
    await waitFor(() => {
      expect(screen.getByTestId('report-quote')).toHaveTextContent('zpráva 1');
    });
    expect(screen.getByText(/Odesílatel se o nahlášení nedozví/)).toBeOnTheScreen();
    expect(screen.getByTestId('report-send')).toBeDisabled();
    await press('report-scam');
    await fireEvent.changeText(screen.getByTestId('report-note'), 'chce platbu mimo');
    api.next(line, apiError(500, 'internal_error'));
    await press('report-send');
    await waitFor(() => {
      expect(screen.getByTestId('report-error')).toBeOnTheScreen();
    });
    expect(mockRouter.back).not.toHaveBeenCalled();
    api.next(
      line,
      json(201, {
        id: message(9).id,
        messageId: message(1).id,
        reason: 'scam',
        status: 'open',
        createdAt: message(9).createdAt,
      }),
    );
    await press('report-send');
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Zpráva nahlášena');
    });
    expect(api.sent(line).at(-1)?.body).toEqual({ reason: 'scam', note: 'chce platbu mimo' });
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

describe('the connection', () => {
  it('is made with a ticket, never with the session token, and only in the foreground', async () => {
    const api = chatServer(fetchMock);
    await renderWithProviders(<RealtimeConnection />);
    await connected();
    const socket = FakeSocket.last();
    expect(socket.url).toContain(`ticket=${encodeURIComponent(TICKET)}`);
    expect(socket.url).not.toContain('token-1');
    const [first] = api.sent('POST /realtime/ticket');
    expect(first?.body).toEqual({ deviceId: expect.any(String) });
    await act(() => {
      changeAppState('inactive');
    });
    expect(socket.closed).toBe(false);
    await act(() => {
      changeAppState('background');
    });
    expect(socket.closed).toBe(true);
    await act(() => {
      changeAppState('active');
    });
    await waitFor(() => {
      expect(FakeSocket.opened).toHaveLength(2);
    });
    // The same installation, a new ticket.
    expect(api.sent('POST /realtime/ticket')[1]?.body).toEqual(first?.body);
  });

  it('ends with the session: no more tickets are asked for', async () => {
    const api = chatServer(fetchMock);
    await renderWithProviders(<RealtimeConnection />);
    await connected();
    api.forget();
    api.next('POST /realtime/ticket', apiError(401, 'unauthenticated'));
    await act(async () => {
      FakeSocket.last().drop(4401);
      await nextTask();
    });
    await waitFor(() => {
      expect(memory.size).toBe(0);
    });
    await act(nextTask);
    expect(api.sent('POST /realtime/ticket')).toHaveLength(1);
    expect(FakeSocket.opened).toHaveLength(1);
  });

  it('is not made for a guest', async () => {
    resetMock();
    chatServer(fetchMock);
    await renderWithProviders(<RealtimeConnection />);
    await act(nextTask);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('M1 Zprávy', () => {
  const show = async (setup: Setup = {}, listed = true) => {
    const api = chatServer(fetchMock, setup);
    api.server.listed = listed;
    await renderWithProviders(
      <>
        <RealtimeConnection />
        <ConversationList />
      </>,
    );
    return api;
  };

  it('shows who, about what, in which role, and what is unread', async () => {
    const last = message(2);
    await show({
      conversation: conversation({ lastMessage: last, lastMessageAt: last.createdAt, unreadCount: 2 }),
    });
    await appears(`conversation-${CHAT.id}`);
    const row = screen.getByTestId(`conversation-${CHAT.id}`);
    expect(row).toHaveTextContent(/Petr Svoboda/);
    expect(row).toHaveTextContent(/Kupuji · Jordan Air Jordan 1 High/);
    expect(row).toHaveTextContent(/zpráva 2/);
    expect(row.props.accessibilityLabel).toContain('2 nepřečtené');
    expect(screen.getByTestId(`unread-${CHAT.id}`)).toBeOnTheScreen();
    await fireEvent.press(row);
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/chat/[conversationId]',
      params: { conversationId: CHAT.id },
    });
  });

  it.each([
    ['my own', mine(1), 'Vy: zpráva 1'],
    ['a photo', message(1, { body: null, imageUrl: `${API_BASE}/x` }), 'Fotka'],
    ['a hidden one', message(1, { body: null, isHidden: true }), 'Zpráva byla skryta'],
  ])('sums up %s', async (_name, lastMessage, text) => {
    const listing = { ...CHAT.listing, status: 'withdrawn' } as const;
    await show({ conversation: conversation({ lastMessage, listing }) });
    await waitFor(() => {
      expect(screen.getByText(text)).toBeOnTheScreen();
    });
    expect(screen.getByText(/Kupuji · Staženo/)).toBeOnTheScreen();
    expect(screen.queryByTestId(`unread-${CHAT.id}`)).toBeNull();
  });

  it('adds a new message without asking again', async () => {
    const api = await show();
    await appears(`conversation-${CHAT.id}`);
    await connected();
    await act(nextTask);
    api.forget();
    await receive({ type: 'message.created', data: message(7) });
    expect(screen.getByText('zpráva 7')).toBeOnTheScreen();
    expect(screen.getByTestId(`unread-${CHAT.id}`)).toBeOnTheScreen();
    expect(api.sent('GET /conversations')).toEqual([]);
  });

  it('leads to the catalogue when there is nothing', async () => {
    await show({}, false);
    await appears('messages-empty');
    await fireEvent.press(screen.getByText('Procházet katalog'));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/');
  });
});

describe('«Napsat prodejci»', () => {
  it('gives way to the conversation', async () => {
    const api = chatServer(fetchMock);
    await renderWithProviders(<OpenChatScreen listingId={CHAT.listing.id} />);
    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith({
        pathname: '/chat/[conversationId]',
        params: { conversationId: CHAT.id },
      });
    });
    expect(api.sent('POST /conversations').map(({ body }) => body)).toEqual([{ listingId: CHAT.listing.id }]);
    expect(ME.id).toBe(CHAT.buyer.id);
  });

  it('says when the listing is gone', async () => {
    const api = chatServer(fetchMock);
    api.next('POST /conversations', apiError(404, 'not_found'));
    await renderWithProviders(<OpenChatScreen listingId={CHAT.listing.id} />);
    await waitFor(() => {
      expect(screen.getByText('Inzerát není dostupný')).toBeOnTheScreen();
    });
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});
