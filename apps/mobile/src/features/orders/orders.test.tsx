import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Order } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { setStringAsync } from 'expo-clipboard';
import { useNetworkState } from 'expo-network';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { useCheckout } from '../../state/checkout';
import { apiError, installFetch, type FetchMock } from '../../test/api';
import { daysAgo, DELIVERED, order, orderId, ordersServer, REFUNDED, sale, SHIPPED } from '../../test/orders';
import { PAYMENT_ID } from '../../test/checkout';
import { pressAlert, spyOnAlert } from '../../test/selling';
import { FakeSocket } from '../../test/socket';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('expo-network', () => ({ useNetworkState: jest.fn(() => ({})) }));

/** U2, U3, U5 and U6 through the real routes. */
let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(useNetworkState).mockReturnValue({});
  resetMock();
  FakeSocket.install();
  fetchMock = installFetch();
  alert = spyOnAlert();
  await saveToken('token-1');
});
afterEach(async () => {
  await act(() => Promise.resolve());
  fetchMock.mockReset();
});

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const shows = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });
const says = (text: string | RegExp) => {
  expect(screen.getByText(text)).toBeOnTheScreen();
};
const row = (n: number) => `order-${orderId(n)}`;
const offline = () => jest.mocked(useNetworkState).mockReturnValue({ isConnected: false });

async function open(url: string, orders: Order[], first: string) {
  const api = ordersServer(fetchMock, orders);
  const app = await renderRouter('./app', { initialUrl: url });
  await shows(first);
  return { ...api, app };
}
const openPurchase = (overrides: Partial<Order>) =>
  open(`/account/orders/${orderId(1)}`, [order(1, overrides)], 'order');
const openSale = (overrides: Partial<Order>) =>
  open(`/account/sales/${orderId(1)}`, [sale(1, overrides)], 'order');
/** What the server says to an open app. */
async function moved({ status }: { status: Order['status'] }) {
  await waitFor(() => {
    expect(FakeSocket.opened).not.toEqual([]);
  });
  await act(async () => {
    FakeSocket.last().hello();
    FakeSocket.last().receive({
      type: 'order.updated',
      data: { orderId: orderId(1), status, paymentStatus: 'paid' },
    });
    await Promise.resolve();
  });
}
const timeline = () => within(screen.getByTestId('order-timeline'));

describe('U2 Moje nákupy', () => {
  it('has what is on its way and what is over apart, and leads to the detail', async () => {
    const { app, queries } = await open(
      '/account/orders',
      [order(1), order(2, SHIPPED), order(3, DELIVERED), order(4, REFUNDED)],
      row(1),
    );
    expect(queries[0]).toBe('role=buyer&status=new&status=shipped');
    expect(screen.getByTestId(row(1))).toHaveTextContent(
      /Objednávka SC-10234 · 12. 3.*Prodejce Petr Svoboda.*Zaplaceno.*5\s990\sKč/,
    );
    expect(within(screen.getByTestId(row(2))).getByText('Odesláno')).toBeOnTheScreen();
    expect(screen.queryByTestId(row(3))).toBeNull();
    await fireEvent.press(screen.getByLabelText('Dokončené'));
    await shows(row(3));
    expect(within(screen.getByTestId(row(3))).getByText('Doručeno')).toBeOnTheScreen();
    expect(within(screen.getByTestId(row(4))).getByText('Zrušeno, peníze vráceny')).toBeOnTheScreen();
    await press(row(3));
    await shows('order');
    expect(app.getPathname()).toBe(`/account/orders/${orderId(3)}`);
    await press('order-detail-back');
    expect(app.getPathname()).toBe('/account/orders');
  });

  it('says that nothing has been bought only when it is so', async () => {
    await open('/account/orders', [], 'orders-empty');
    await waitFor(() => {
      says('Zatím jste nic nekoupili');
    });
    says('Procházet katalog');
  });

  it('knows that everything is over', async () => {
    await open('/account/orders', [order(1, DELIVERED)], 'orders-empty');
    says('Žádné aktivní nákupy');
    expect(screen.queryByText('Zatím jste nic nekoupili')).toBeNull();
  });

  it('offers another try after a failure', async () => {
    const { server } = ordersServer(fetchMock, [order(1)]);
    server.isDown = true;
    await renderRouter('./app', { initialUrl: '/account/orders' });
    await waitFor(
      () => {
        says('Něco se pokazilo');
      },
      { timeout: 10_000 },
    );
    server.isDown = false;
    await fireEvent.press(screen.getByText('Zkusit znovu'));
    await shows(row(1));
  }, 15_000);
});

describe('U3 Detail objednávky', () => {
  it('shows what has happened, the pair, the way and the sum', async () => {
    await openPurchase({ ...SHIPPED, trackingNumber: 'Z 123' });
    expect(timeline().getByLabelText('Zaplaceno, 12. 3. 14:20')).toBeOnTheScreen();
    expect(timeline().getByLabelText('Odesláno, 13. 3. 14:20, aktuální stav')).toBeOnTheScreen();
    expect(timeline().getByLabelText('Doručeno, zatím ne')).toBeOnTheScreen();
    says('Prodejce Petr Svoboda');
    says('Air Jordan 1 Chicago');
    says(/EU 43 · 5\s890\sKč/);
    expect(within(screen.getByTestId('order-delivery')).getByText('Zásilkovna')).toBeOnTheScreen();
    says(/^5\s990\sKč$/);
    says('Pokud převzetí nepotvrdíte, potvrdíme ho automaticky 27. 3.');
    says('S problémem se obraťte na prodejce v chatu.');
    // Nobody but the support cancels (D2-8).
    expect(screen.queryByText(/zrušit/i)).toBeNull();
    await press('copy-Číslo zásilky');
    expect(setStringAsync).toHaveBeenCalledWith('Z 123');
  });

  it('confirms the delivery only after a question', async () => {
    const { steps } = await openPurchase(SHIPPED);
    await press('confirm-delivery');
    expect(alert).toHaveBeenCalledWith(
      'Potvrdit převzetí?',
      'Potvrďte, až budete mít boty v ruce. Prodejci se tím uvolní peníze.',
      expect.any(Array),
    );
    expect(steps).toEqual([]);
    await act(async () => {
      pressAlert(alert, 'Potvrdit převzetí');
      // A second tap on the way does nothing.
      pressAlert(alert, 'Potvrdit převzetí');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(timeline().getByLabelText('Doručeno, 15. 3. 14:20')).toBeOnTheScreen();
    });
    expect(steps).toHaveLength(1);
    expect(screen.queryByTestId('confirm-delivery')).toBeNull();
  });

  it('sends the same decision again after a lost answer', async () => {
    const { server, steps } = await openPurchase(SHIPPED);
    const confirm = async () => {
      await press('confirm-delivery');
      await act(async () => {
        pressAlert(alert, 'Potvrdit převzetí');
        await Promise.resolve();
      });
    };
    server.answer = () => Promise.reject(new TypeError('offline'));
    await confirm();
    await shows('toast');
    await confirm();
    await waitFor(() => {
      expect(screen.queryByTestId('confirm-delivery')).toBeNull();
    });
    expect(steps).toHaveLength(2);
    expect(steps[0]?.key).toBe(steps[1]?.key);
  });

  it('says that the order has moved meanwhile and shows how it is now', async () => {
    const { server } = await openPurchase(SHIPPED);
    server.answer = () => {
      server.orders = [order(1, REFUNDED)];
      return apiError(409, 'invalid_state');
    };
    await press('confirm-delivery');
    await act(async () => {
      pressAlert(alert, 'Potvrdit převzetí');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Objednávka se mezitím změnila');
    });
    await waitFor(() => {
      expect(screen.getByTestId('order-status')).toHaveTextContent('Zrušeno, peníze vráceny');
    });
  });

  it('tells why it was cancelled and that the money comes back', async () => {
    await openPurchase({ ...REFUNDED, paidAt: order(1).paidAt });
    expect(
      timeline().getByLabelText(/^Zrušeno, 14. 3. 14:20 Zrušeno administrátorem: Prodejce pár nemá\.$/),
    ).toBeOnTheScreen();
    expect(
      timeline().getByLabelText(/^Peníze vráceny, 14. 3. 14:20 Peníze vrátíme na kartu$/),
    ).toBeOnTheScreen();
    expect(timeline().queryByLabelText(/Doručeno/)).toBeNull();
  });

  it('tells an automatic confirmation from their own', async () => {
    await openPurchase({ ...DELIVERED, deliveredBy: 'auto' });
    expect(timeline().getByLabelText(/^Doručeno \(potvrzeno automaticky\), 15. 3./)).toBeOnTheScreen();
  });

  it('leads to the conversation with the seller, there is one or not', async () => {
    const { app } = await openPurchase({});
    await press('order-chat');
    expect(app.getPathname()).toBe('/chat/new');
    expect(app.getSearchParams()).toEqual({ listingId: order(1).items[0]?.listingId });
  });

  it('does nothing without a connection, and says so', async () => {
    await openPurchase(SHIPPED);
    offline();
    await moved(SHIPPED);
    await waitFor(() => {
      expect(screen.getByTestId('confirm-delivery')).toBeDisabled();
    });
    says('Vyžaduje připojení');
  });

  it('says when there is no such order', async () => {
    await open(`/account/orders/${orderId(9)}`, [], 'order-gone');
    says('Tato položka už neexistuje');
    says('Zpět');
  });

  it('is refreshed when the server says that it has moved', async () => {
    const { server } = await openPurchase({});
    server.orders = [order(1, SHIPPED)];
    await moved(SHIPPED);
    await shows('confirm-delivery');
  });
});

describe('U5 Moje prodeje', () => {
  it('starts with what waits for the seller', async () => {
    const { queries, app } = await open(
      '/account/sales',
      [sale(1, { paidAt: daysAgo(2) }), sale(2, SHIPPED), sale(3, DELIVERED)],
      row(1),
    );
    expect(queries[0]).toBe('role=seller&status=new');
    expect(screen.getByTestId(row(1))).toHaveTextContent(
      /Air Jordan 1 Chicago.*Petr Svoboda · zaplaceno před 2 dny.*K odeslání/,
    );
    await fireEvent.press(screen.getByLabelText('Odeslané'));
    await shows(row(2));
    await fireEvent.press(screen.getByLabelText('Dokončené'));
    await shows(row(3));
    expect(queries.at(-1)).toBe('role=seller&status=delivered&status=cancelled');
    await press(row(3));
    await shows('order');
    expect(app.getPathname()).toBe(`/account/sales/${orderId(3)}`);
  });
});

describe('U6 Detail prodeje', () => {
  it('says where to send the parcel, everything ready to be copied', async () => {
    await openSale({});
    says('Kupující Petr Svoboda');
    says('Kam poslat');
    const rows: readonly (readonly [string, string])[] = [
      ['Výdejní místo', 'Z-BOX Praha 6, Evropská 120'],
      ['Jméno', 'Jana Nováková'],
      ['Telefon', '+420777123456'],
      ['E-mail', 'jana@example.test'],
    ];
    for (const [label, value] of rows) {
      await press(`copy-${label}`);
      expect(setStringAsync).toHaveBeenLastCalledWith(value);
    }
    says('Nemůžete pár odeslat? Napište kupujícímu, objednávku může zrušit jen podpora SoleCheck.');
    // There is no conversation, and the seller does not start one.
    expect(screen.queryByTestId('order-chat')).toBeNull();
  });

  it('ships with a number, or without one', async () => {
    const { steps, app } = await openSale({});
    await press('ship');
    await shows('ship-sheet');
    expect(app.getPathname()).toBe(`/account/sales/${orderId(1)}/ship`);
    await fireEvent.changeText(screen.getByTestId('tracking-number'), 'Ž 1');
    says('Písmena bez diakritiky, číslice, mezery a pomlčky.');
    expect(screen.getByTestId('ship-sheet-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('tracking-number'), ' Z 123-4 ');
    await press('ship-sheet-confirm');
    await waitFor(() => {
      expect(app.getPathname()).toBe(`/account/sales/${orderId(1)}`);
    });
    expect(steps).toEqual([
      {
        path: `/orders/${orderId(1)}/ship`,
        body: { trackingNumber: 'Z 123-4' },
        key: expect.any(String),
      },
    ]);
    await waitFor(() => {
      says('Peníze se uvolní po převzetí, nejpozději 27. 3.');
    });
    expect(screen.queryByTestId('ship')).toBeNull();
  });

  it('keeps the sheet with the reason when it has not worked, and the key with it', async () => {
    const { server, steps } = await openSale({});
    await press('ship');
    await shows('ship-sheet');
    server.answer = () => Promise.reject(new TypeError('offline'));
    await press('ship-sheet-confirm');
    await shows('ship-sheet-error');
    await press('ship-sheet-confirm');
    await waitFor(() => {
      expect(steps).toHaveLength(2);
    });
    expect(steps[0]).toEqual(steps[1]);
    expect(steps[0]?.body).toEqual({});
  });

  it('closes the sheet when the order cannot be shipped any more', async () => {
    const { server, app } = await openSale({});
    await press('ship');
    await shows('ship-sheet');
    server.answer = () => apiError(409, 'invalid_state');
    await press('ship-sheet-confirm');
    await waitFor(() => {
      expect(app.getPathname()).toBe(`/account/sales/${orderId(1)}`);
    });
    expect(screen.getByTestId('toast')).toHaveTextContent('Objednávka se mezitím změnila');
  });

  it('writes to the buyer who has written, and tells when the money is there', async () => {
    const conversationId = orderId(700);
    const items = sale(1).items.map((item) => ({ ...item, conversationId }));
    const { app } = await openSale({ ...DELIVERED, items, fundsReleaseAt: DELIVERED.deliveredAt });
    // March of this year may still be ahead of whoever runs the test.
    if (Date.parse(DELIVERED.deliveredAt) <= Date.now()) says('Peníze jsou v peněžence.');
    await press('order-chat');
    expect(app.getPathname()).toBe(`/chat/${conversationId}`);
  });

  it('leads from a finished sale to its money', async () => {
    const { app } = await openSale({ ...DELIVERED, fundsReleaseAt: daysAgo(1) });
    await press('open-wallet');
    expect(app.getPathname()).toBe('/account/wallet');
  });

  it('does not while the money is still held', async () => {
    await openSale({ ...DELIVERED, fundsReleaseAt: daysAgo(-1) });
    expect(screen.queryByTestId('open-wallet')).toBeNull();
  });
});

it('U1 says what waits, and leads there', async () => {
  const { app } = await open('/account', [sale(1)], 'account-sales');
  await waitFor(() => {
    expect(screen.getByLabelText('Moje prodeje, 2 k odeslání')).toBeOnTheScreen();
  });
  expect(screen.getByLabelText('Moje nákupy, 1 na cestě')).toBeOnTheScreen();
  await press('account-orders');
  expect(app.getPathname()).toBe('/account/orders');
  await press('purchases-back');
  await press('account-sales');
  await shows(row(1));
});

it('leads from K5 to the order, and from there never back to the payment', async () => {
  const { app } = await open('/cart', [order(1)], 'cart-screen');
  useCheckout.getState().set({
    result: {
      paymentId: PAYMENT_ID,
      orders: [{ id: orderId(1), displayNumber: 'SC-10234', sellerName: 'Petr' }],
      listingIds: [],
    },
  });
  await act(() => {
    router.push({ pathname: '/checkout/result', params: { paymentId: PAYMENT_ID } });
  });
  await shows('show-orders');
  await press('show-orders');
  await shows('order');
  expect(app.getPathname()).toBe(`/account/orders/${orderId(1)}`);
  await press('order-detail-back');
  expect(app.getPathname()).toBe('/account');
});

it('asks a guest who has tapped a notification to sign in', async () => {
  resetMock();
  ordersServer(fetchMock, []);
  await renderRouter('./app', { initialUrl: `/account/orders/${orderId(1)}` });
  await shows('purchase-guest');
});
