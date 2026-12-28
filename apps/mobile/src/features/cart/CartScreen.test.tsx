import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { CheckoutQuote } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Network from 'expo-network';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { clearPendingIntent, peekPendingIntent } from '../../auth/pending-intent';
import { saveToken } from '../../auth/token-store';
import { useCart, type CartItem } from '../../state/cart';
import { apiError, bodyOf, installFetch, json, ME, type FetchMock } from '../../test/api';
import { cartItem, EVA, quoteOf, resetCart } from '../../test/cart';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { CartScreen } from './CartScreen';

let mockRouter: MockRouter & { navigate: jest.Mock };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useFocusEffect: () => undefined }));

const NBSP = '\u00a0';
const [first, second, third] = [cartItem(1), cartItem(2, { priceCzk: 1250, seller: EVA }), cartItem(3)];
const network = jest.spyOn(Network, 'useNetworkState');
let fetchMock: FetchMock;

beforeEach(async () => {
  resetMock();
  clearPendingIntent();
  await resetCart();
  mockRouter = { ...createMockRouter(), navigate: jest.fn() };
  network.mockReturnValue({ isConnected: true, isInternetReachable: true });
  fetchMock = installFetch();
});

/** Renders K1 with these pairs; `answer` is the server's, given the pairs it was asked about. */
async function openCart(
  items: readonly CartItem[],
  {
    answer = quoteOf,
    user,
  }: { answer?: (asked: CartItem[]) => CheckoutQuote | Response; user?: object } = {},
) {
  for (const item of items) await useCart.getState().add(item);
  if (user) await saveToken('token-1');
  fetchMock.mockImplementation((input, init) => {
    if ((input as string).endsWith('/me')) return Promise.resolve(json(200, { ...ME, ...user }));
    const { listingIds } = JSON.parse(init?.body as string) as { listingIds: string[] };
    const result = answer(items.filter(({ listingId }) => listingIds.includes(listingId)));
    return Promise.resolve(result instanceof Response ? result : json(200, result));
  });
  await renderWithProviders(<CartScreen />);
}
const settled = () =>
  waitFor(() => {
    expect(screen.getByTestId('cart-totals')).toBeOnTheScreen();
  });
const press = (id: string) => fireEvent.press(screen.getByTestId(id));

describe('K1 Košík', () => {
  it('invites to the catalogue when empty, and asks the server nothing', async () => {
    await openCart([]);
    await waitFor(() => {
      expect(screen.getByText('Košík je prázdný')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Procházet katalog' }));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows a guest the pairs by seller and the totals of the server', async () => {
    await openCart([first, second, third]);
    await settled();
    expect(bodyOf(fetchMock)).toEqual({
      listingIds: [first.listingId, second.listingId, third.listingId],
    });
    expect(screen.getByText('Prodává Tomáš')).toBeOnTheScreen();
    expect(screen.getByText('Prodává Eva')).toBeOnTheScreen();
    expect(screen.getAllByText('EU 43 · Nošené · AI 9/10')).toHaveLength(3);
    expect(screen.getByText(`13${NBSP}030${NBSP}Kč`)).toBeOnTheScreen();
    expect(screen.getByText(`2 × 100${NBSP}Kč`)).toBeOnTheScreen();
    expect(screen.getByText('Každý prodejce posílá zvlášť.')).toBeOnTheScreen();
    expect(screen.getByText(`13${NBSP}230${NBSP}Kč`)).toBeOnTheScreen();
  });

  it('marks what cannot be bought and leaves it out of the total', async () => {
    await openCart([first, second, third], {
      answer: (asked) =>
        quoteOf(asked, { unavailable: { [first.listingId]: 'sold', [second.listingId]: 'reserved' } }),
    });
    await settled();
    expect(screen.getByText('Prodáno')).toBeOnTheScreen();
    expect(screen.getByText('Rezervováno')).toBeOnTheScreen();
    expect(screen.getByText('Zkuste to za pár minut')).toBeOnTheScreen();
    expect(screen.queryByText('Prodává Eva')).toBeNull();
    expect(screen.getByText(`5${NBSP}990${NBSP}Kč`)).toBeOnTheScreen();
    expect(screen.getByTestId('cart-proceed')).toBeEnabled();
  });

  it('cannot go on with nothing left to buy', async () => {
    await openCart([first], {
      answer: (asked) => quoteOf(asked, { unavailable: { [first.listingId]: 'not_found' } }),
    });
    await waitFor(() => {
      expect(screen.getByText('Už není v nabídce')).toBeOnTheScreen();
    });
    expect(screen.getByTestId('cart-proceed')).toBeDisabled();
    expect(screen.queryByTestId('cart-totals')).toBeNull();
  });

  it('points out a changed price until the buyer goes on with it', async () => {
    await openCart([first], {
      user: {},
      answer: (asked) => quoteOf(asked, { prices: { [first.listingId]: 6100 } }),
    });
    await settled();
    expect(screen.getByText('Cena změněna')).toBeOnTheScreen();
    await press('cart-proceed');
    await waitFor(() => {
      expect(useCart.getState().items?.[0]?.priceCzk).toBe(6100);
    });
    await waitFor(() => {
      expect(screen.queryByText('Cena změněna')).toBeNull();
    });
  });

  it('removes a pair, counts again and puts it back', async () => {
    await openCart([first, second]);
    await settled();
    await press(`cart-remove-${first.listingId}`);
    await waitFor(() => {
      expect(screen.getByText(`1${NBSP}350${NBSP}Kč`)).toBeOnTheScreen();
    });
    expect(screen.queryByText('Prodává Tomáš')).toBeNull();
    await press('toast-action');
    await waitFor(() => {
      expect(useCart.getState().items).toEqual([first, second]);
    });
  });

  it('keeps the remembered prices when the server does not answer, and offers a retry', async () => {
    let isBroken = true;
    await openCart([first], {
      answer: (asked) => (isBroken ? apiError(500, 'internal_error') : quoteOf(asked)),
    });
    await waitFor(() => {
      expect(screen.getByText('Ceny se nepodařilo ověřit')).toBeOnTheScreen();
    });
    expect(screen.getByText(`5${NBSP}890${NBSP}Kč`)).toBeOnTheScreen();
    expect(screen.getByTestId('cart-proceed')).toBeDisabled();
    isBroken = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Zkusit znovu' }));
    await settled();
    expect(screen.queryByTestId('cart-unverified')).toBeNull();
  });

  it('works offline for looking, not for buying', async () => {
    network.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await openCart([first]);
    await waitFor(() => {
      expect(screen.getByTestId(`cart-item-${first.listingId}`)).toBeOnTheScreen();
    });
    expect(screen.getByTestId('cart-proceed')).toBeDisabled();
    expect(screen.getByText('Vyžaduje připojení')).toBeOnTheScreen();
  });
});

describe('«Pokračovat k doručení»', () => {
  it.each([
    [499_899, true],
    [499_900, false],
  ])('with a second pair for %i Kč goes on: %s', async (priceCzk, isAllowed) => {
    // 500 000 Kč and 100 Kč for shipping are there already.
    const dear = cartItem(3, { priceCzk: 500_000 });
    await openCart([dear, cartItem(4, { priceCzk })], { user: {} });
    await settled();
    const reason = screen.queryByText(
      `Najednou lze zaplatit nejvýše 999${NBSP}999${NBSP}Kč. Rozdělte nákup.`,
    );
    if (isAllowed) expect(reason).toBeNull();
    else expect(reason).toBeOnTheScreen();
    await act(() => press('cart-proceed'));
    expect(mockRouter.push).toHaveBeenCalledTimes(isAllowed ? 1 : 0);
  });

  it('sends a guest through A0 and back to the cart', async () => {
    await openCart([first]);
    await settled();
    await press('cart-proceed');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/login-required', params: { reason: 'buy' } });
    expect(peekPendingIntent()).toEqual({ reason: 'buy', href: '/cart' });
  });

  it('sends an unverified buyer through A6', async () => {
    await openCart([first], { user: { emailVerified: false } });
    await settled();
    await act(() => press('cart-proceed'));
    expect(mockRouter.push).toHaveBeenCalledWith('/verify-required');
  });

  it('leads a verified buyer to the delivery', async () => {
    await openCart([first], { user: {} });
    await settled();
    await act(() => press('cart-proceed'));
    expect(mockRouter.push).toHaveBeenCalledWith('/checkout/delivery');
  });
});
