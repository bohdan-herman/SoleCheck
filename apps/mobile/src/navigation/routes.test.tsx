import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { themes } from '@solecheck/design/tokens';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { resetMock } from '../../__mocks__/expo-secure-store';
import { saveToken } from '../auth/token-store';
import { redirectSystemPath } from '../../app/+native-intent';
import { useCart } from '../state/cart';
import { useCheckout } from '../state/checkout';
import { usePreferences } from '../state/preferences';
import { apiError, installFetch, json, ME, type FetchMock } from '../test/api';
import { cartItem, quoteOf, resetCart } from '../test/cart';
import { PUBLIC_CONFIG } from '../test/checkout';
import { chatServer, conversation, message } from '../test/chat';
import { listingCard, listingDetail, listingPage } from '../test/listings';
import { aiCheck, draft, sellingServer } from '../test/selling';
import { FakeSocket } from '../test/socket';

let fetchMock: FetchMock;

beforeEach(() => {
  resetMock();
  FakeSocket.install();
  fetchMock = installFetch();
  fetchMock.mockImplementation((input) => {
    const { pathname } = new URL(input as string);
    if (pathname.endsWith('/listings')) return Promise.resolve(json(200, listingPage([listingCard(1)])));
    return Promise.resolve(json(200, listingDetail()));
  });
});
afterEach(() => {
  fetchMock.mockReset();
});

describe('the start of the app', () => {
  it('draws nothing until the chosen theme is known, then only in that theme', async () => {
    usePreferences.setState(usePreferences.getInitialState(), true);
    let answer: (stored: string) => void = () => undefined;
    const getItem = jest.spyOn(AsyncStorage, 'getItem').mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await renderRouter('./app', { initialUrl: '/' });
    expect(screen.queryByTestId('tab-index')).toBeNull();
    expect(getItem).toHaveBeenCalledWith('preferences.v1');
    await act(() => {
      answer(JSON.stringify({ theme: 'dark', sizeSystem: 'EU' }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('tab-index')).toBeOnTheScreen();
    });
    expect(screen.getByText('Katalog')).toHaveStyle({ color: themes.dark.text.primary });
    await act(() => {
      usePreferences.getState().change({ theme: 'system' });
    });
  });
});

describe('catalogue routes with the real layouts', () => {
  it('leads from the grid to the detail, its photos and back', async () => {
    const { id } = listingDetail();
    const app = await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() => {
      expect(screen.getByTestId(`listing-${id}`)).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId(`listing-${id}`));
    await waitFor(() => {
      expect(screen.getByTestId('buyer-bar')).toBeOnTheScreen();
    });
    expect(app.getPathname()).toBe(`/listing/${id}`);
    await fireEvent.press(screen.getByTestId('gallery-0'));
    expect(app.getPathname()).toBe(`/listing/${id}/photos`);
    await fireEvent.press(screen.getByTestId('photos-close'));
    expect(app.getPathname()).toBe(`/listing/${id}`);
    await fireEvent.press(screen.getByTestId('detail-back'));
    expect(app.getPathname()).toBe('/');
    await act(() => Promise.resolve());
  });

  it.each(['/filter', '/sort', '/saved-filters', '/ai-info'] as const)('has the sheet %s', async (path) => {
    const app = await renderRouter('./app', { initialUrl: '/' });
    await act(() => {
      router.push(path);
    });
    expect(app.getPathname()).toBe(path);
    expect(screen.queryByText(/Unmatched/)).toBeNull();
  });
});

describe('the selling wizard with the real layouts', () => {
  const { photos, id } = listingDetail();
  const FILLED = { sizeEu: 43, condition: 'used', priceCzk: 5890 } as const;
  const shows = (testID: string) =>
    waitFor(() => {
      expect(screen.getByTestId(testID)).toBeOnTheScreen();
    });

  it('goes model → details → photos → summary, back a step, and closes to P0', async () => {
    await saveToken('token-1');
    sellingServer(fetchMock, draft({ ...FILLED, photos }));
    const app = await renderRouter('./app', { initialUrl: '/sell' });
    await shows('new-listing');
    await fireEvent.press(screen.getByTestId('new-listing'));
    await shows(`model-${listingDetail().product.id}`);
    await fireEvent.press(screen.getByTestId(`model-${listingDetail().product.id}`));
    await shows('sell-details');
    expect(app.getSearchParams()).toEqual({ listingId: id });
    await fireEvent.press(screen.getByTestId('details-continue'));
    await shows('sell-photos');
    await fireEvent.press(screen.getByTestId('photos-continue'));
    await shows('sell-summary');
    expect(app.getPathname()).toBe('/sell/summary');
    await fireEvent.press(screen.getByTestId('wizard-back'));
    expect(app.getPathname()).toBe('/sell/photos');
    await fireEvent.press(screen.getByTestId('wizard-close'));
    await waitFor(() => {
      expect(app.getPathname()).toBe('/sell');
    });
    expect(screen.getByTestId('sell-screen')).toBeOnTheScreen();
  });

  it('leads from the result to the published listing and back to P0', async () => {
    await saveToken('token-1');
    const check = aiCheck({ status: 'completed' });
    sellingServer(fetchMock, listingDetail({ isOwn: true, latestAiCheck: check }));
    const app = await renderRouter('./app', { initialUrl: '/sell' });
    await shows('new-listing');
    await act(() => {
      router.push({ pathname: '/sell/result/[listingId]', params: { listingId: id } });
    });
    await shows('result-published');
    await fireEvent.press(screen.getByTestId('show-listing'));
    await shows('owner-bar');
    expect(app.getPathname()).toBe(`/listing/${id}`);
    await fireEvent.press(screen.getByTestId('detail-back'));
    expect(app.getPathname()).toBe('/sell');
    await act(() => Promise.resolve());
  });

  it('goes from the summary to the result, then to «Moje inzeráty» and back to P0', async () => {
    await saveToken('token-1');
    sellingServer(fetchMock, draft({ ...FILLED, photos }));
    const app = await renderRouter('./app', { initialUrl: '/sell' });
    await shows('new-listing');
    await act(() => {
      router.push({ pathname: '/sell/photos', params: { listingId: id } });
    });
    await shows('sell-photos');
    await fireEvent.press(screen.getByTestId('photos-continue'));
    await shows('submit');
    await fireEvent.press(screen.getByTestId('submit'));
    await shows('result-waiting');
    expect(app.getPathname()).toBe(`/sell/result/${id}`);
    await fireEvent.press(screen.getByTestId('result-done'));
    await shows('my-listings');
    expect(app.getPathname()).toBe('/account/listings');
    await fireEvent.press(screen.getByTestId('segment-checking'));
    await shows(`my-listing-${id}`);
    await fireEvent.press(screen.getByTestId('my-listings-back'));
    // Neither the result nor the steps before it are left behind.
    expect(app.getPathname()).toBe('/sell');
    await act(() => Promise.resolve());
  });

  it('goes from a rejected listing back to its photos', async () => {
    await saveToken('token-1');
    const latestAiCheck = aiCheck({ status: 'reviewed', reviewNote: 'Rozmazaný štítek.' });
    sellingServer(fetchMock, listingDetail({ isOwn: true, status: 'rejected', aiCard: null, latestAiCheck }));
    const app = await renderRouter('./app', { initialUrl: `/sell/result/${id}` });
    await shows('retry-listing');
    await fireEvent.press(screen.getByTestId('retry-listing'));
    await shows('sell-photos');
    expect(app.getPathname()).toBe('/sell/photos');
    await act(() => Promise.resolve());
  });

  it('has nothing to show without a draft', async () => {
    await saveToken('token-1');
    sellingServer(fetchMock, draft());
    const app = await renderRouter('./app', { initialUrl: '/sell/photos' });
    await waitFor(() => {
      expect(app.getPathname()).toBe('/sell');
    });
  });
});

describe('the chat with the real layouts', () => {
  const CHAT = conversation({ lastMessage: message(1), lastMessageAt: message(1).createdAt, unreadCount: 1 });
  const PATH = `/chat/${CHAT.id}`;
  const signedIn = async () => {
    await saveToken('token-1');
    const api = chatServer(fetchMock, { conversation: CHAT, messages: [message(1)] });
    api.server.badges.unreadConversations = 3;
    // Whatever else the app asks for; the catalogue is not what this is about.
    const chat = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((input, init) => {
      const { pathname } = new URL(input as string);
      if (pathname.endsWith('/listings')) return Promise.resolve(json(200, listingPage([])));
      if (pathname.includes('/listings/')) return Promise.resolve(json(200, listingDetail()));
      return chat?.(input, init) ?? Promise.resolve(apiError(404, 'not_found'));
    });
  };
  const shows = (testID: string) =>
    waitFor(() => {
      expect(screen.getByTestId(testID)).toBeOnTheScreen();
    });

  it('counts unread conversations on the tab and leads from the list to the chat and back', async () => {
    await signedIn();
    const app = await renderRouter('./app', { initialUrl: '/messages' });
    await shows(`conversation-${CHAT.id}`);
    await waitFor(() => {
      expect(screen.getByTestId('tab-messages')).toHaveProp('accessibilityLabel', 'Zprávy, 3 nepřečtené');
    });
    await fireEvent.press(screen.getByTestId(`conversation-${CHAT.id}`));
    await shows('chat-feed');
    expect(app.getPathname()).toBe(PATH);
    await fireEvent.press(screen.getByTestId('chat-back'));
    expect(app.getPathname()).toBe('/messages');
    await act(() => Promise.resolve());
  });

  it('leads from «Napsat prodejci» to the chat, and back to the listing', async () => {
    await signedIn();
    const listing = `/listing/${listingDetail().id}` as const;
    const app = await renderRouter('./app', { initialUrl: '/' });
    await act(() => {
      router.push(listing);
    });
    await shows('cta-chat');
    await fireEvent.press(screen.getByTestId('cta-chat'));
    await shows('chat-feed');
    expect(app.getPathname()).toBe(PATH);
    await fireEvent.press(screen.getByTestId('chat-back'));
    expect(app.getPathname()).toBe(listing);
    await act(() => Promise.resolve());
  });
});

describe('the checkout with the real layouts', () => {
  const item = cartItem(1);
  const shows = (testID: string) =>
    waitFor(() => {
      expect(screen.getByTestId(testID)).toBeOnTheScreen();
    });
  const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));

  it('goes from the cart to the payment and forgets everything when it closes', async () => {
    await resetCart();
    await useCart.getState().add(item);
    await saveToken('token-1');
    fetchMock.mockImplementation((input) => {
      const { pathname } = new URL(input as string);
      if (pathname.endsWith('/me')) return Promise.resolve(json(200, { ...ME, phone: '+420777123456' }));
      if (pathname.endsWith('/quote')) return Promise.resolve(json(200, quoteOf([item])));
      if (pathname.endsWith('/config')) return Promise.resolve(json(200, PUBLIC_CONFIG));
      return Promise.resolve(apiError(404, 'not_found'));
    });
    const app = await renderRouter('./app', { initialUrl: '/cart' });
    await shows('cart-totals');
    await press('cart-proceed');
    await shows('carrier-ppl');
    expect(app.getPathname()).toBe('/checkout/delivery');
    await press('carrier-ppl');
    await press('choose-point');
    expect(app.getPathname()).toBe('/checkout/pickup-point');
    await fireEvent.changeText(screen.getByTestId('pickup-label'), 'Parcelshop Praha 6, Evropská 120');
    await press('pickup-use');
    expect(app.getPathname()).toBe('/checkout/delivery');
    await press('delivery-continue');
    await shows('payment-summary');
    expect(app.getPathname()).toBe('/checkout/payment');
    expect(useCheckout.getState().recipient).not.toBeNull();

    await act(() => {
      router.dismissTo('/cart');
    });
    expect(app.getPathname()).toBe('/cart');
    await waitFor(() => {
      expect(useCheckout.getState()).toMatchObject({ method: null, point: null, recipient: null });
    });
  });

  it('is not for guests', async () => {
    const app = await renderRouter('./app', { initialUrl: '/checkout/delivery' });
    await waitFor(() => {
      expect(app.getPathname()).toBe('/cart');
    });
    await act(() => Promise.resolve());
  });

  it('leaves the way back from the bank to Stripe', () => {
    expect(redirectSystemPath({ path: 'solecheck://stripe-redirect?x=1', initial: false })).toBeNull();
    expect(redirectSystemPath({ path: 'solecheck://safepay/', initial: false })).toBeNull();
    expect(redirectSystemPath({ path: 'solecheck://listing/1', initial: true })).toBe(
      'solecheck://listing/1',
    );
  });
});
