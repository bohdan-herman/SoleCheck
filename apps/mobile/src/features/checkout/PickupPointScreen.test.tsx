import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ShippingMethod } from '@solecheck/contracts';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import type { WebViewProps } from 'react-native-webview';
import { createOnShouldStartLoadWithRequest } from 'react-native-webview/lib/WebViewShared';
import type { ShouldStartLoadRequestEvent } from 'react-native-webview/lib/WebViewTypes';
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
  jest.restoreAllMocks();
});

async function openPoint(method: ShippingMethod) {
  useCheckout.getState().setMethod(method);
  await renderWithProviders(<PickupPointScreen />);
}
const BY_HAND = 'Zadejte adresu výdejního místa ručně.';
const NO_MAP = `Mapu se nepodařilo načíst. ${BY_HAND}`;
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

  it('is closed in: no new windows and nothing of the session', async () => {
    await openPoint('balikovna');
    const { setSupportMultipleWindows, source } = widget().props as {
      setSupportMultipleWindows: boolean;
      source: { html: string };
    };
    expect(setSupportMultipleWindows).toBe(false);
    expect(source.html).not.toContain('token-secret');
    expect(source.html).not.toContain(ME.email);
  });

  it.each([
    ['https://b2c.cpost.cz/locations/?type=BALIKOVNY', true],
    ['about:srcdoc', true],
    ['https://example.com/', false],
    ['http://b2c.cpost.cz/', false],
    ['tel:123', false],
    ['intent://scan/#Intent;end', false],
    ['market://details?id=x', false],
    ['javascript:alert(1)', false],
    ['data:text/html,x', false],
  ])('%s loads: %s, and never opens another app', async (url, isLoaded) => {
    const canOpen = jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await openPoint('balikovna');
    const { originWhitelist, onShouldStartLoadWithRequest } = widget().props as WebViewProps;
    const load = jest.fn();
    // The gate of the library itself: what its whitelist refuses, it gives to the system.
    createOnShouldStartLoadWithRequest(
      load,
      originWhitelist ?? [],
      onShouldStartLoadWithRequest,
    )({
      nativeEvent: { url, lockIdentifier: 1 },
    } as ShouldStartLoadRequestEvent);
    await act(() => Promise.resolve());
    expect(load).toHaveBeenCalledWith(isLoaded, url, 1);
    expect(canOpen).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it.each(['error', 'renderProcessGone', 'contentProcessDidTerminate'])(
    'lets the point be typed in after %s',
    async (event) => {
      await openPoint('balikovna');
      await fireEvent(widget(), event, {});
      expect(screen.getByTestId('pickup-manual')).toBeOnTheScreen();
      expect(screen.getByText(NO_MAP)).toBeOnTheScreen();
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

  it('blames no map when the buyer prefers to type', async () => {
    await openPoint('balikovna');
    await press('pickup-by-hand');
    expect(screen.getByText(BY_HAND)).toBeOnTheScreen();
    expect(screen.queryByText(/Mapu se nepodařilo/)).toBeNull();
  });

  it.each(['ppl', 'zasilkovna'] as const)('is typed in for %s without a widget', async (method) => {
    await openPoint(method);
    expect(screen.getByText(BY_HAND)).toBeOnTheScreen();
    expect(screen.queryByText(/Mapu se nepodařilo/)).toBeNull();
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
