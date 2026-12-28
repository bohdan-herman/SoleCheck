import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { PaymentIntentStatus } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { useCart } from '../../state/cart';
import { useCheckout } from '../../state/checkout';
import { apiError, installFetch, json, ME, type FetchMock } from '../../test/api';
import { cartItem, resetCart } from '../../test/cart';
import { PAYMENT_ID, paymentOf } from '../../test/checkout';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { ResultScreen } from './ResultScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useFocusEffect: () => undefined }));

const [bought, other] = [cartItem(1), cartItem(2)];
let fetchMock: FetchMock;
let asked: number;

beforeEach(async () => {
  resetMock();
  await resetCart();
  useCheckout.getState().reset();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
  asked = 0;
  await saveToken('token-1');
  await useCart.getState().add(bought);
  await useCart.getState().add(other);
});
afterEach(() => {
  jest.useRealTimers();
});

const ORDERS = [
  { id: 'a', displayNumber: 'SC-10234', sellerName: 'Tomáš' },
  { id: 'b', displayNumber: 'SC-10235', sellerName: 'Eva' },
];

/** The payment as the server sees it at every question, the last one repeated. */
async function openResult(statuses: (PaymentIntentStatus | 'offline')[], orders = ORDERS) {
  useCheckout.getState().set({ result: { paymentId: PAYMENT_ID, orders, listingIds: [bought.listingId] } });
  fetchMock.mockImplementation((input) => {
    if ((input as string).endsWith('/me')) return Promise.resolve(json(200, ME));
    const status = statuses[Math.min(asked, statuses.length - 1)] ?? 'offline';
    asked += 1;
    return status === 'offline'
      ? Promise.reject(new TypeError('offline'))
      : Promise.resolve(json(200, paymentOf({ status })));
  });
  await renderWithProviders(<ResultScreen paymentId={PAYMENT_ID} />);
}
const shows = (id: string) =>
  waitFor(
    () => {
      expect(screen.getByTestId(id)).toBeOnTheScreen();
    },
    { timeout: 8_000 },
  );

describe('K5 Výsledek platby', () => {
  it('waits for the server, names every order and takes the bought pairs out of the cart', async () => {
    const haptic = jest.spyOn(Haptics, 'notificationAsync');
    await openResult(['requires_payment', 'offline', 'processing', 'succeeded']);
    expect(screen.getByText('Ověřujeme platbu…')).toBeOnTheScreen();
    await shows('result-paid');
    expect(screen.getByText('Zaplaceno. Děkujeme!')).toBeOnTheScreen();
    expect(screen.getByText('SC-10234 · prodejce Tomáš')).toBeOnTheScreen();
    expect(screen.getByText('SC-10235 · prodejce Eva')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Moje nákupy' })).toBeOnTheScreen();
    await waitFor(() => {
      expect(useCart.getState().items?.map(({ listingId }) => listingId)).toEqual([other.listingId]);
    });
    expect(haptic).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Moje nákupy' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/account/orders');
    await fireEvent.press(screen.getByTestId('keep-shopping'));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
    haptic.mockRestore();
  }, 15_000);

  it('offers the order itself when there is one', async () => {
    await openResult(['succeeded'], ORDERS.slice(0, 1));
    await shows('result-paid');
    await fireEvent.press(screen.getByRole('button', { name: 'Zobrazit objednávku' }));
    // «Zpět» of the order leads to the account, never to the payment.
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/account');
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/account/orders/[id]',
      params: { id: 'a' },
    });
  });

  it('is still paid when one order of several has been cancelled since', async () => {
    await openResult(['partially_refunded']);
    await shows('result-paid');
    expect(screen.getByText('Zaplaceno. Děkujeme!')).toBeOnTheScreen();
    expect(screen.queryByTestId('result-refunded')).toBeNull();
    await waitFor(() => {
      expect(useCart.getState().items?.map(({ listingId }) => listingId)).toEqual([other.listingId]);
    });
  });

  it.each([
    ['canceled', 'result-canceled', 'Nic jsme vám nestrhli.'],
    ['refunded', 'result-refunded', 'Peníze vrátíme na kartu.'],
  ] as const)('%s: says what becomes of the money and keeps the cart', async (status, id, text) => {
    await openResult([status]);
    await shows(id);
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(useCart.getState().items).toHaveLength(2);
    await fireEvent.press(screen.getByRole('button', { name: 'Zpět do košíku' }));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/cart');
  });

  it('stops asking after 30 seconds and says that the bank decides', async () => {
    jest.useFakeTimers();
    await openResult(['processing']);
    await act(() => jest.advanceTimersByTimeAsync(29_000));
    expect(screen.getByTestId('result-verifying')).toBeOnTheScreen();
    await act(() => jest.advanceTimersByTimeAsync(1_500));
    expect(screen.getByText('Platbu ještě ověřujeme.')).toBeOnTheScreen();
    const before = asked;
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(asked).toBe(before);
    expect(useCart.getState().items).toHaveLength(2);
  });

  it('does not wait for a payment that is not there', async () => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve((input as string).endsWith('/me') ? json(200, ME) : apiError(404, 'not_found')),
    );
    await renderWithProviders(<ResultScreen paymentId={PAYMENT_ID} />);
    await waitFor(() => {
      expect(screen.getByText('Něco se pokazilo')).toBeOnTheScreen();
    });
  });
});
