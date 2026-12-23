import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ShippingMethod } from '@solecheck/contracts';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { useCheckout } from '../../state/checkout';
import { installFetch, json, ME } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { PickupPointScreen } from './PickupPointScreen';
import { PAGE_ORIGIN } from './widget-message';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useFocusEffect: () => undefined,
  Redirect: () => null,
}));

beforeEach(async () => {
  resetMock();
  await saveToken('token-secret');
  installFetch().mockImplementation(() => Promise.resolve(json(200, ME)));
  useCheckout.getState().reset();
  mockRouter = createMockRouter();
});
afterEach(() => {
  jest.useRealTimers();
});

async function openPoint(method: ShippingMethod) {
  useCheckout.getState().setMethod(method);
  await renderWithProviders(<PickupPointScreen />);
}
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const widget = () => screen.getByTestId('pickup-widget');
const send = (message: unknown, url = `${PAGE_ORIGIN}/`) =>
  fireEvent(widget(), 'message', { nativeEvent: { url, data: JSON.stringify(message) } });
const BALIKOVNA = {
  type: 'widget',
  data: { message: 'pickerResult', point: { id: 7, name: 'Praha 10', address: 'Černokostelecká 20' } },
};

describe('K3 Výdejní místo', () => {
  it('takes the point from the widget and goes back', async () => {
    await openPoint('balikovna');
    expect(screen.getByText('Výdejní místo · Balíkovna')).toBeOnTheScreen();
    expect(screen.getByTestId('pickup-loading')).toBeOnTheScreen();
    await send({ type: 'loaded' });
    expect(screen.queryByTestId('pickup-loading')).toBeNull();
    await send(BALIKOVNA, 'https://b2c.cpost.cz/locations/');
    expect(useCheckout.getState().point).toBeNull();
    await send(BALIKOVNA);
    expect(useCheckout.getState().point).toEqual({
      pointId: '7',
      pointLabel: 'Praha 10, Černokostelecká 20',
    });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('is closed in: a narrow whitelist, no other pages and nothing of the session', async () => {
    await openPoint('balikovna');
    const { originWhitelist, setSupportMultipleWindows, source, onShouldStartLoadWithRequest } = widget()
      .props as {
      originWhitelist: string[];
      setSupportMultipleWindows: boolean;
      source: { html: string };
      onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
    };
    expect(originWhitelist).toEqual([PAGE_ORIGIN, 'https://b2c.cpost.cz']);
    expect(setSupportMultipleWindows).toBe(false);
    expect(onShouldStartLoadWithRequest({ url: 'https://example.com/' })).toBe(false);
    expect(source.html).not.toContain('token-secret');
    expect(source.html).not.toContain(ME.email);
  });

  it.each(['error', 'renderProcessGone', 'contentProcessDidTerminate'])(
    'lets the point be typed in after %s',
    async (event) => {
      await openPoint('balikovna');
      await fireEvent(widget(), event, {});
      expect(screen.getByTestId('pickup-manual')).toBeOnTheScreen();
    },
  );

  it('gives the widget 15 seconds, unless it is there', async () => {
    jest.useFakeTimers();
    await openPoint('balikovna');
    await act(() => {
      jest.advanceTimersByTime(14_000);
    });
    expect(screen.queryByTestId('pickup-manual')).toBeNull();
    await act(() => {
      jest.advanceTimersByTime(1_000);
    });
    expect(screen.getByTestId('pickup-manual')).toBeOnTheScreen();
  });

  it.each(['ppl', 'zasilkovna'] as const)('is typed in for %s without a widget', async (method) => {
    await openPoint(method);
    expect(
      screen.getByText('Mapu se nepodařilo načíst. Zadejte adresu výdejního místa ručně.'),
    ).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('pickup-label'), 'Box');
    await press('pickup-use');
    expect(screen.getByText('Zadejte název a adresu výdejního místa.')).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('pickup-label'), ' Z-BOX Praha 6,\nEvropská 120 ');
    await press('pickup-use');
    expect(useCheckout.getState().point).toEqual({
      pointId: null,
      pointLabel: 'Z-BOX Praha 6, Evropská 120',
    });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});
