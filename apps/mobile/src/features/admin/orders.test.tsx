import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Order } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { ADMIN } from '../../test/admin';
import { apiError, installFetch, type FetchMock } from '../../test/api';
import { DELIVERED, order, orderId, ordersServer, REFUNDED, SHIPPED } from '../../test/orders';
import { pressAlert, spyOnAlert } from '../../test/selling';
import { FakeSocket } from '../../test/socket';

/** AD10 and AD11 through the real routes. */
let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;

beforeEach(async () => {
  jest.clearAllMocks();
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
const row = (n: number) => `order-${orderId(n)}`;
const seen = (n: number, overrides: Partial<Order> = {}) => order(n, { myRole: 'admin', ...overrides });

async function open(url: string, orders: Order[], first: string) {
  const api = ordersServer(fetchMock, orders, ADMIN);
  const app = await renderRouter('./app', { initialUrl: url });
  await shows(first);
  return { ...api, app };
}
const openOrder = (overrides: Partial<Order> = {}) =>
  open(`/admin/orders/${orderId(1)}`, [seen(1, overrides)], 'order');
const detail = `/admin/orders/${orderId(1)}`;

async function openCancellation() {
  const api = await openOrder(SHIPPED);
  await press('cancel-order');
  await shows('cancel-sheet');
  await fireEvent.changeText(screen.getByTestId('cancel-reason'), ' Prodejce pár nemá. ');
  return api;
}
/** The button of the sheet and the answer to the question after it. */
async function confirmCancellation() {
  await press('cancel-sheet-confirm');
  await act(async () => {
    pressAlert(alert, 'Zrušit a vrátit peníze');
    await Promise.resolve();
  });
}

describe('AD10', () => {
  it('leads from the administration through the filters to an order', async () => {
    const { queries, app } = await open('/admin', [seen(1), seen(2, SHIPPED)], 'admin-orders');
    await press('admin-orders');
    await shows(row(1));
    expect(queries).toEqual(['paymentStatus=paid']);
    expect(screen.getByTestId(row(1))).toHaveTextContent(
      /SC-10234.*Jana Nováková → Petr Svoboda.*Zaplaceno.*5\s990\sKč/,
    );
    await press('status-shipped');
    await waitFor(() => {
      expect(screen.queryByTestId(row(1))).toBeNull();
    });
    await shows(row(2));
    await fireEvent.press(screen.getByLabelText('Vrácené'));
    await waitFor(() => {
      expect(queries.at(-1)).toBe('paymentStatus=refunded');
    });
    expect(screen.queryByTestId('status-shipped')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Zaplacené'));
    await shows(row(2));
    await press(row(2));
    await shows('order');
    expect(app.getPathname()).toBe(`/admin/orders/${orderId(2)}`);
  });

  it('says when there is nothing', async () => {
    await open('/admin/orders', [], 'orders-empty');
    expect(screen.getByText('Žádné objednávky')).toBeOnTheScreen();
  });
});

describe('AD11', () => {
  it('shows both sides and where the parcel goes, and no chat', async () => {
    await openOrder();
    for (const text of ['Kupující Jana Nováková', 'Prodejce Petr Svoboda', '+420777123456']) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    expect(screen.queryByTestId('order-chat')).toBeNull();
  });

  it('takes the next step with a note', async () => {
    const { steps, app } = await openOrder();
    await press('set-status');
    await shows('status-sheet');
    await fireEvent.changeText(screen.getByTestId('status-note'), 'doklad v e-mailu');
    await press('status-sheet-confirm');
    await waitFor(() => {
      expect(app.getPathname()).toBe(detail);
    });
    expect(steps).toEqual([
      {
        path: `${detail}/status`,
        body: { status: 'shipped', note: 'doklad v e-mailu' },
        key: expect.any(String),
      },
    ]);
    await waitFor(() => {
      expect(screen.getByTestId('set-status')).toHaveTextContent('Označit jako doručené');
    });
  });

  it('gives the money back after a reason and a question', async () => {
    const { steps, app } = await openOrder(SHIPPED);
    await press('cancel-order');
    await shows('cancel-sheet');
    expect(screen.getByTestId('cancel-sheet-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('cancel-reason'), ' ab ');
    expect(screen.getByTestId('cancel-sheet-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('cancel-reason'), 'Prodejce pár nemá.');
    await press('relist');
    await press('cancel-sheet-confirm');
    expect(alert).toHaveBeenCalledWith(
      'Zrušit a vrátit peníze?',
      expect.stringMatching(/^Kupujícímu vrátíme 5\s990\sKč\.$/),
      expect.any(Array),
    );
    expect(steps).toEqual([]);
    await act(async () => {
      pressAlert(alert, 'Zrušit a vrátit peníze');
      pressAlert(alert, 'Zrušit a vrátit peníze');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(app.getPathname()).toBe(detail);
    });
    expect(steps.map(({ body }) => body)).toEqual([{ reason: 'Prodejce pár nemá.', relistListing: false }]);
    await waitFor(() => {
      expect(screen.getByTestId('order-status')).toHaveTextContent('Zrušeno, peníze vráceny');
    });
    expect(screen.queryByTestId('admin-order-actions')).toBeNull();
  });

  it('stays in the sheet when Stripe does not answer, and asks for the same thing again', async () => {
    const { server, steps } = await openCancellation();
    server.answer = () => apiError(502, 'payment_provider_error');
    await confirmCancellation();
    await shows('cancel-sheet-error');
    expect(screen.getByText('Stripe teď neodpovídá, zkuste to znovu.')).toBeOnTheScreen();
    await confirmCancellation();
    await waitFor(() => {
      expect(steps).toHaveLength(2);
    });
    expect(steps[0]).toEqual(steps[1]);
    expect(steps[0]?.body).toEqual({ reason: 'Prodejce pár nemá.', relistListing: true });
  });

  it('waits in the sheet while the money is just going back, and gets the cancelled order then', async () => {
    const { server, steps, app } = await openCancellation();
    const isReadAgain = () => fetchMock.mock.calls.filter(([url]) => (url as string).endsWith(detail)).length;
    const before = isReadAgain();
    server.answer = () => apiError(409, 'refund_in_progress');
    await confirmCancellation();
    await shows('cancel-sheet-error');
    expect(screen.getByText('Vracení peněz právě probíhá. Zkuste to za chvíli.')).toBeOnTheScreen();
    expect(screen.getByTestId('cancel-reason').props.value).toBe(' Prodejce pár nemá. ');
    await waitFor(() => {
      expect(isReadAgain()).toBeGreaterThan(before);
    });
    await confirmCancellation();
    await waitFor(() => {
      expect(app.getPathname()).toBe(detail);
    });
    expect(steps[0]).toEqual(steps[1]);
  });

  it('says that the seller has the money already', async () => {
    const { server, app } = await openCancellation();
    server.answer = () => {
      server.orders = [seen(1, DELIVERED)];
      return apiError(409, 'funds_released');
    };
    await confirmCancellation();
    await waitFor(() => {
      expect(app.getPathname()).toBe(detail);
    });
    expect(screen.getByTestId('toast')).toHaveTextContent(
      'Peníze už byly uvolněny prodejci, objednávku nelze zrušit v aplikaci.',
    );
    await waitFor(() => {
      expect(screen.queryByTestId('cancel-order')).toBeNull();
    });
  });

  it.each([
    ['delivered', DELIVERED],
    ['cancelled', REFUNDED],
    ['never paid', { paymentStatus: 'pending', paidAt: null } as const],
  ])('offers nothing about an order that is %s', async (_name, overrides) => {
    await openOrder(overrides);
    expect(screen.queryByTestId('admin-order-actions')).toBeNull();
  });
});
