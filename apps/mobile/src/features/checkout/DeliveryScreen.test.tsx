import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Me } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { useCart } from '../../state/cart';
import { useCheckout } from '../../state/checkout';
import { apiError, installFetch, json, ME, type FetchMock } from '../../test/api';
import { cartItem, EVA, resetCart } from '../../test/cart';
import { POINT, PUBLIC_CONFIG } from '../../test/checkout';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { DeliveryScreen } from './DeliveryScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useFocusEffect: () => undefined }));

let fetchMock: FetchMock;
let patches: unknown[];

beforeEach(async () => {
  resetMock();
  await resetCart();
  useCheckout.getState().reset();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
  patches = [];
});

async function openDelivery({ user = {}, patch }: { user?: Partial<Me>; patch?: Response } = {}) {
  await saveToken('token-1');
  await useCart.getState().add(cartItem(1));
  await useCart.getState().add(cartItem(2, { seller: EVA }));
  const me = { ...ME, ...user };
  fetchMock.mockImplementation((input, init) => {
    if ((input as string).endsWith('/config')) return Promise.resolve(json(200, PUBLIC_CONFIG));
    if (init?.method !== 'PATCH') return Promise.resolve(json(200, me));
    const body = JSON.parse(init.body as string) as object;
    patches.push(body);
    return Promise.resolve(patch ?? json(200, { ...me, ...body }));
  });
  await renderWithProviders(<DeliveryScreen />);
  await waitFor(() => {
    expect(screen.getByTestId('carrier-ppl')).toBeOnTheScreen();
  });
}
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const type = (id: string, text: string) => fireEvent.changeText(screen.getByTestId(id), text);
const choosePoint = async () => {
  await press('carrier-zasilkovna');
  await act(() => {
    useCheckout.getState().set({ point: POINT });
  });
};

describe('K2 Doručení', () => {
  it('needs a carrier and a point, and says so', async () => {
    await openDelivery();
    expect(screen.getAllByText(/100\sKč za prodejce/)).toHaveLength(3);
    expect(screen.queryByTestId('choose-point')).toBeNull();
    expect(screen.getByTestId('delivery-hint')).toHaveTextContent('Vyberte výdejní místo');
    await press('carrier-zasilkovna');
    await press('choose-point');
    expect(mockRouter.push).toHaveBeenCalledWith('/checkout/pickup-point');
    expect(screen.getByText('Všichni prodejci pošlou zásilku na toto místo.')).toBeOnTheScreen();
  });

  it('forgets the point of another carrier', async () => {
    await openDelivery();
    await choosePoint();
    expect(screen.getByTestId('point-label')).toHaveTextContent(POINT.pointLabel);
    await press('carrier-balikovna');
    expect(screen.queryByTestId('point-label')).toBeNull();
  });

  it('checks the contact and goes on to the payment', async () => {
    await openDelivery();
    await choosePoint();
    await type('recipient-phone', '123');
    await type('recipient-email', 'nonsense');
    await press('delivery-continue');
    expect(screen.getByText('Zadejte platné telefonní číslo, např. 777 123 456.')).toBeOnTheScreen();
    expect(screen.getByText('Zadejte platný e-mail.')).toBeOnTheScreen();
    expect(mockRouter.push).not.toHaveBeenCalled();

    await type('recipient-phone', '777 123 456');
    await type('recipient-email', 'jana@example.test');
    await press('delivery-continue');
    expect(mockRouter.push).toHaveBeenCalledWith('/checkout/payment');
    expect(useCheckout.getState().recipient).toEqual({
      name: ME.name,
      phone: '+420777123456',
      email: 'jana@example.test',
    });
    // Nobody has asked for it to be saved.
    expect(patches).toEqual([]);
  });

  it('saves the phone to the profile only when asked to', async () => {
    await openDelivery();
    await choosePoint();
    expect(screen.queryByTestId('save-phone')).toBeNull();
    await type('recipient-phone', '777 123 456');
    await press('save-phone');
    await press('delivery-continue');
    await waitFor(() => {
      expect(patches).toEqual([{ phone: '+420777123456' }]);
    });
  });

  it('does not stop the purchase when the phone cannot be saved', async () => {
    await openDelivery({ patch: apiError(500, 'internal_error') });
    await choosePoint();
    await type('recipient-phone', '777 123 456');
    await press('save-phone');
    await press('delivery-continue');
    expect(mockRouter.push).toHaveBeenCalledWith('/checkout/payment');
    await waitFor(() => {
      expect(screen.getByText('Telefon se nepodařilo uložit do profilu.')).toBeOnTheScreen();
    });
  });

  it('fills in the profile and offers nothing to save', async () => {
    await openDelivery({ user: { phone: '+420777123456' } });
    expect(screen.getByTestId('recipient-phone')).toHaveProp('value', '777 123 456');
    expect(screen.queryByTestId('save-phone')).toBeNull();
  });

  it('writes neither the phone nor the address to the device', async () => {
    await openDelivery();
    await choosePoint();
    await type('recipient-phone', '777 123 456');
    await press('delivery-continue');
    const stored = JSON.stringify(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()));
    expect(stored).not.toContain('777');
    expect(stored).not.toContain('Evropská');
  });
});
