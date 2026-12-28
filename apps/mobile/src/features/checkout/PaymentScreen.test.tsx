import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { CheckoutSession } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, BackHandler, type Text as NativeText } from 'react-native';
import {
  initPaymentSheet,
  presentPaymentSheet,
  resetStripe,
} from '../../../__mocks__/@stripe/stripe-react-native';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { clearPendingIntent, peekPendingIntent } from '../../auth/pending-intent';
import { saveToken } from '../../auth/token-store';
import { useCart } from '../../state/cart';
import { useCheckout } from '../../state/checkout';
import { apiError, installFetch, json, ME, type FetchMock } from '../../test/api';
import { cartItem, EVA, quoteOf, resetCart } from '../../test/cart';
import { fillDelivery, PAYMENT_ID, paymentOf, RECIPIENT, sessionOf } from '../../test/checkout';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { pressAlert, spyOnAlert } from '../../test/selling';
import { PaymentScreen } from './PaymentScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => {
  const { Text: MockText } = jest.requireActual<{ Text: typeof NativeText }>('react-native');
  return {
    useRouter: () => mockRouter,
    useFocusEffect: () => undefined,
    Redirect: ({ href }: { href: string }) => <MockText testID="redirect">{href}</MockText>,
  };
});

// Without the manifest of a real app there is no scheme.
jest.mock('expo-linking', () => ({ createURL: (path: string) => `solecheck://${path}` }));

const NBSP = '\u00a0';
const ITEMS = [cartItem(1), cartItem(2, { priceCzk: 1250, seller: EVA })];
const QUOTE = quoteOf(ITEMS);
const RESULT = { pathname: '/checkout/result', params: { paymentId: PAYMENT_ID } };
type Request = { key: string | null; body: Record<string, unknown> };
type Reply = () => Response | Promise<Response>;

let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;
let checkouts: Request[];
let cancels: number;
let onCheckout: Reply;
let onCancel: Reply;
/** What Stripe says about the payment when the sheet has failed. */
let onVerify: Reply;
let verified: string[];

beforeEach(async () => {
  resetMock();
  resetStripe();
  clearPendingIntent();
  await resetCart();
  fillDelivery();
  process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_test_123';
  mockRouter = createMockRouter();
  alert = spyOnAlert();
  alert.mockClear();
  fetchMock = installFetch();
  checkouts = [];
  cancels = 0;
  onCheckout = () => json(201, sessionOf(QUOTE));
  onCancel = () => json(200, paymentOf({ status: 'canceled' }));
  onVerify = () => json(200, paymentOf());
  verified = [];
});
afterEach(() => {
  jest.useRealTimers();
  delete process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY;
});

async function openPayment() {
  await saveToken('token-1');
  for (const item of ITEMS) await useCart.getState().add(item);
  fetchMock.mockImplementation(async (input, init) => {
    const path = input as string;
    if (path.endsWith('/me')) return json(200, ME);
    if (path.endsWith('/quote')) return json(200, QUOTE);
    if (path.endsWith('/cancel')) {
      cancels += 1;
      return onCancel();
    }
    if (path.includes(`/payments/${PAYMENT_ID}`)) {
      verified.push(path);
      return onVerify();
    }
    checkouts.push({
      key: new Headers(init?.headers).get('idempotency-key'),
      body: JSON.parse(init?.body as string) as Record<string, unknown>,
    });
    return onCheckout();
  });
  await renderWithProviders(<PaymentScreen />);
  await waitFor(() => {
    expect(screen.getByTestId('payment-summary')).toBeOnTheScreen();
  });
}
const press = (id: string) => act(() => fireEvent.press(screen.getByTestId(id)));
const pay = () => press('pay');
const closeSheet = () => {
  presentPaymentSheet.mockResolvedValueOnce({ error: { code: 'Canceled', message: 'closed' } });
};
/** The buyer has opened the sheet once and closed it: the pairs are reserved. */
async function reserved() {
  await openPayment();
  closeSheet();
  await pay();
  await waitFor(() => {
    expect(screen.getByTestId('reservation')).toBeOnTheScreen();
  });
}
const conflict = (details: object) =>
  json(409, {
    error: { code: 'listing_unavailable', message: 'server text', requestId: 'req-1', details },
  });

describe('K4 Souhrn a platba', () => {
  it('shows what is bought, from whom, where to and for how much', async () => {
    await openPayment();
    expect(screen.getByText(`Prodejce Tomáš: 5${NBSP}890${NBSP}Kč + doprava 100${NBSP}Kč`)).toBeOnTheScreen();
    expect(screen.getByText(`Prodejce Eva: 1${NBSP}250${NBSP}Kč + doprava 100${NBSP}Kč`)).toBeOnTheScreen();
    expect(screen.getByText('Z-BOX Praha 6, Evropská 120')).toBeOnTheScreen();
    expect(screen.getByTestId('payment-total')).toHaveTextContent(`7${NBSP}340${NBSP}Kč`);
    expect(screen.getByRole('button', { name: `Zaplatit 7${NBSP}340${NBSP}Kč` })).toBeOnTheScreen();
    expect(screen.queryByTestId('reservation')).toBeNull();
  });

  it('reserves the pairs, opens the sheet of Stripe and leads to K5', async () => {
    await openPayment();
    await pay();
    expect(mockRouter.replace).toHaveBeenCalledWith(RESULT);
    expect(checkouts).toHaveLength(1);
    expect(checkouts[0]?.key).toMatch(/^[\da-f-]{36}$/);
    expect(checkouts[0]?.body).toEqual({
      listingIds: ITEMS.map(({ listingId }) => listingId),
      shipping: {
        method: 'zasilkovna',
        pointId: '12345',
        pointLabel: 'Z-BOX Praha 6, Evropská 120',
      },
      recipient: RECIPIENT,
      expectedTotalCzk: 7340,
    });
    expect(initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentIntentClientSecret: 'pi_1_secret_2',
        merchantDisplayName: 'SoleCheck',
        returnURL: 'solecheck://stripe-redirect',
        link: { display: 'never' },
      }),
    );
    const [params] = initPaymentSheet.mock.calls[0] ?? [];
    expect(params).not.toHaveProperty('applePay');
    expect(params).not.toHaveProperty('googlePay');
    expect(useCheckout.getState().result?.orders.map(({ displayNumber }) => displayNumber)).toEqual([
      'SC-10234',
      'SC-10235',
    ]);
  });

  it('starts one payment for two quick taps', async () => {
    await openPayment();
    const button = screen.getByTestId('pay');
    await act(async () => {
      await Promise.all([fireEvent.press(button), fireEvent.press(button)]);
    });
    expect(checkouts).toHaveLength(1);
    expect(presentPaymentSheet).toHaveBeenCalledTimes(1);
  });

  it('goes back to the cart when there is no delivery, as after a restart', async () => {
    useCheckout.getState().reset();
    await renderWithProviders(<PaymentScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/cart');
  });

  it('reserves nothing in a build without a key of Stripe', async () => {
    delete process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    await openPayment();
    await pay();
    expect(screen.getByTestId('payment-error')).toHaveTextContent(/Platební brána teď neodpovídá/);
    expect(checkouts).toEqual([]);
  });
});

describe('a closed sheet (N1)', () => {
  it('keeps the pairs: the same payment can be paid again', async () => {
    await reserved();
    expect(screen.getByTestId('reservation')).toHaveTextContent(/Páry máte rezervované ještě (20:00|19:5\d)/);
    expect(cancels).toBe(0);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    // What has been reserved cannot be sent elsewhere any more.
    expect(screen.queryByTestId('change-delivery')).toBeNull();
    await pay();
    expect(checkouts).toHaveLength(1);
    expect(initPaymentSheet).toHaveBeenCalledTimes(2);
    expect(initPaymentSheet.mock.calls[1]).toEqual(initPaymentSheet.mock.calls[0]);
    expect(mockRouter.replace).toHaveBeenCalledWith(RESULT);
  });

  it.each([
    ['nothing has been paid', () => json(200, paymentOf())],
    ['nobody can say', () => Promise.reject(new TypeError('offline'))],
    ['the server is down', () => apiError(500, 'internal_error')],
  ] as [string, Reply][])('says that the sheet has failed when %s', async (_name, reply) => {
    onVerify = reply;
    presentPaymentSheet.mockResolvedValueOnce({ error: { code: 'Failed', message: 'secret detail' } });
    await openPayment();
    await pay();
    expect(verified).toHaveLength(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('payment-error')).toHaveTextContent(
      'Platbu se nepodařilo dokončit. Zkuste to znovu.',
    );
    expect(screen.queryByText(/secret detail/)).toBeNull();
    expect(screen.getByTestId('reservation')).toBeOnTheScreen();
  });
});

describe('a sheet that fails after the money has moved', () => {
  const failures: [string, () => void][] = [
    ['fails', () => presentPaymentSheet.mockResolvedValue({ error: { code: 'Failed', message: '' } })],
    ['throws', () => presentPaymentSheet.mockRejectedValue(new Error('native'))],
    // Stripe does not prepare the sheet for an intent that is paid already.
    [
      'cannot be prepared',
      () => initPaymentSheet.mockResolvedValue({ error: { code: 'Failed', message: '' } }),
    ],
  ];
  it.each(failures)('leads to K5 when it %s', async (_name, fail) => {
    fail();
    onVerify = () => json(200, paymentOf({ status: 'succeeded' }));
    await openPayment();
    await pay();
    expect(mockRouter.replace).toHaveBeenCalledWith(RESULT);
    expect(verified[0]).toContain(`/payments/${PAYMENT_ID}?verify=true`);
    expect(screen.queryByTestId('payment-error')).toBeNull();
  });

  it('finds out with the next try when the connection was down', async () => {
    presentPaymentSheet.mockResolvedValue({ error: { code: 'Failed', message: '' } });
    onVerify = () => Promise.reject(new TypeError('offline'));
    await openPayment();
    await pay();
    expect(screen.getByTestId('payment-error')).toBeOnTheScreen();
    onVerify = () => json(200, paymentOf({ status: 'processing' }));
    await pay();
    expect(checkouts).toHaveLength(1);
    expect(mockRouter.replace).toHaveBeenCalledWith(RESULT);
  });

  it('asks nothing when the buyer has only closed it', async () => {
    await reserved();
    expect(verified).toEqual([]);
  });
});

describe('three ways to cancel', () => {
  it('by the button', async () => {
    await reserved();
    await press('cancel-payment');
    expect(cancels).toBe(1);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/cart');
    expect(useCheckout.getState().reservation).toBeNull();
  });

  it('by leaving, after a question', async () => {
    await reserved();
    await press('checkout-back');
    expect(alert).toHaveBeenCalledWith('Zrušit platbu?', 'Rezervace párů se uvolní.', expect.anything());
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(cancels).toBe(0);
    await act(() => {
      pressAlert(alert, 'Zrušit platbu');
    });
    await waitFor(() => {
      expect(mockRouter.dismissTo).toHaveBeenCalledWith('/cart');
    });
    expect(cancels).toBe(1);
  });

  it('by the time running out', async () => {
    onCheckout = () => {
      const now = Date.now();
      const at = (ms: number) => new Date(now + ms).toISOString();
      // The clock of the server is an hour ahead; only the length counts.
      return json(201, sessionOf(QUOTE, { createdAt: at(3_600_000), expiresAt: at(3_600_000 + 1_200) }));
    };
    await reserved();
    await waitFor(
      () => {
        expect(alert).toHaveBeenCalledWith(
          'Rezervace vypršela',
          'Zkontrolujte košík a zkuste to znovu.',
          expect.anything(),
          expect.anything(),
        );
      },
      { timeout: 4_000 },
    );
    expect(cancels).toBe(1);
    pressAlert(alert, 'Zpět do košíku');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/cart');
  });

  it('asks nothing before anything is reserved', async () => {
    await openPayment();
    await press('checkout-back');
    expect(alert).not.toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('does the same for the hardware button of Android', async () => {
    const listen = jest.spyOn(BackHandler, 'addEventListener');
    await reserved();
    const handler = listen.mock.calls.at(-1)?.[1];
    await act(() => {
      expect(handler?.({} as never)).toBe(true);
    });
    expect(alert).toHaveBeenCalledTimes(1);
    listen.mockRestore();
  });

  it('leads to K5 when the money has moved after all', async () => {
    onCancel = () => apiError(409, 'invalid_state');
    await reserved();
    await press('cancel-payment');
    expect(mockRouter.replace).toHaveBeenCalledWith(RESULT);
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  });

  it('stays while the server cannot say whether it is canceled', async () => {
    onCancel = () => apiError(502, 'payment_provider_error');
    await reserved();
    await press('cancel-payment');
    expect(screen.getByTestId('payment-error')).toBeOnTheScreen();
    expect(screen.getByTestId('reservation')).toBeOnTheScreen();
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  });
});

describe('the timer', () => {
  it('waits for the open sheet, and speaks only at five minutes and at one', async () => {
    const speak = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await openPayment();
    let close: (answer: { error: { code: string; message: string } }) => void = () => undefined;
    presentPaymentSheet.mockReturnValueOnce(
      new Promise((resolve) => {
        close = resolve;
      }),
    );
    await pay();
    await waitFor(() => {
      expect(screen.getByTestId('reservation')).toBeOnTheScreen();
    });
    const clock = jest.spyOn(Date, 'now');
    const start = Date.now();
    const goTo = async (minutes: number) => {
      clock.mockReturnValue(start + minutes * 60_000);
      await act(() => new Promise((resolve) => setTimeout(resolve, 1_100)));
    };
    await goTo(10);
    expect(speak).not.toHaveBeenCalled();
    await goTo(15.5);
    await goTo(19.5);
    expect(speak.mock.calls).toEqual([
      ['Páry máte rezervované ještě 5 minut.'],
      ['Páry máte rezervované ještě 1 minutu.'],
    ]);
    await goTo(21);
    expect(screen.getByTestId('reservation')).toHaveTextContent(/0:00/);
    expect(cancels).toBe(0);
    await act(() => {
      close({ error: { code: 'Canceled', message: '' } });
    });
    await waitFor(() => {
      expect(cancels).toBe(1);
    });
    clock.mockRestore();
    speak.mockRestore();
  }, 15_000);
});

describe('refusals of POST /checkout', () => {
  const [first] = ITEMS;
  it.each([
    ['a pair is gone', { listingIds: [first?.listingId] }, 'Některé páry už nejsou k dispozici'],
    ['the price has changed', { listingIds: [] }, 'Cena se změnila'],
  ])('%s: back to the cart', async (_name, details, title) => {
    onCheckout = () => conflict(details);
    await openPayment();
    await pay();
    expect(alert).toHaveBeenCalledWith(title, undefined, expect.anything(), expect.anything());
    pressAlert(alert, 'Zpět do košíku');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/cart');
    expect(presentPaymentSheet).not.toHaveBeenCalled();
  });

  it('leads to the result of an earlier payment that has the pairs', async () => {
    onCheckout = () => conflict({ listingIds: [first?.listingId], paymentId: PAYMENT_ID });
    await openPayment();
    await pay();
    expect(alert).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith(RESULT);
  });

  it('says why when the purchase is more than one payment can be', async () => {
    onCheckout = () => apiError(409, 'payment_too_large');
    await openPayment();
    await pay();
    expect(screen.getByTestId('payment-error')).toHaveTextContent(/Najednou lze zaplatit nejvýše/);
    expect(screen.queryByTestId('reservation')).toBeNull();
  });

  it('sends an unverified buyer to A6', async () => {
    onCheckout = () => apiError(403, 'email_not_verified');
    await openPayment();
    await pay();
    expect(mockRouter.push).toHaveBeenCalledWith('/verify-required');
    expect(peekPendingIntent()).toEqual({ reason: 'buy', href: '/cart' });
  });

  it('uses a new key after an answer, and the same one after none', async () => {
    await openPayment();
    onCheckout = () => apiError(502, 'payment_provider_error');
    await pay();
    expect(screen.getByTestId('payment-error')).toHaveTextContent(
      'Platební brána teď neodpovídá. Nic jsme vám nestrhli, zkuste to za chvíli.',
    );
    onCheckout = () => Promise.reject(new TypeError('offline'));
    await pay();
    expect(screen.getByTestId('payment-error')).toHaveTextContent(/Nepodařilo se spojit se serverem/);
    onCheckout = () => json(201, sessionOf(QUOTE));
    await pay();
    const keys = checkouts.map(({ key }) => key);
    expect(keys[1]).not.toBe(keys[0]);
    expect(keys[2]).toBe(keys[1]);
    expect(mockRouter.replace).toHaveBeenCalledWith(RESULT);
  });

  it('does not open the sheet for a payment that has ended in the meantime', async () => {
    const ended: CheckoutSession = sessionOf(QUOTE, { status: 'succeeded' });
    onCheckout = () => json(201, ended);
    await openPayment();
    await pay();
    expect(presentPaymentSheet).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith(RESULT);
  });
});
