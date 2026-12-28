import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { isRunningInExpoGo } from 'expo';
import { Linking, Platform, Pressable, Text } from 'react-native';
import { resetMock } from '../../__mocks__/expo-secure-store';
import { useSession } from '../auth/session';
import { saveToken } from '../auth/token-store';
import { ChangePasswordScreen } from '../features/account/ChangePasswordScreen';
import { SettingsScreen } from '../features/account/SettingsScreen';
import { apiError, bodyOf, installFetch, json, ME, noContent, type FetchMock } from '../test/api';
import { renderWithProviders } from '../test/render';
import { createMockRouter } from '../test/router';
import { registerPush, shouldAskForPush } from './notifications';
import { hrefOf, PushNotifications } from './PushNotifications';
import { PushPromptSheet } from './PushPromptSheet';

/** plan.md M4.4: only the Android build has pushes; everywhere else nothing happens, quietly. */
const mockRouter = createMockRouter();
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
const mockConfig: { extra: object } = { extra: {} };
jest.mock('expo-constants', () => ({
  __esModule: true,
  // Read late: the factory runs before the line above it.
  default: {
    get expoConfig() {
      return mockConfig;
    },
  },
}));
jest.mock('expo', () => ({
  ...jest.requireActual<object>('expo'),
  isRunningInExpoGo: jest.fn(() => false),
}));

type Response = { notification: { request: { content: { data?: unknown } } } };
const mockPush = {
  permission: { granted: true, canAskAgain: true },
  answer: true,
  last: null as Response | null,
  tap: null as ((response: Response) => void) | null,
  loaded: jest.fn(),
  unregister: jest.fn(() => Promise.resolve()),
};
jest.mock('./module', () => ({
  loadNotifications: () => {
    mockPush.loaded();
    return Promise.resolve({
      AndroidImportance: { HIGH: 4 },
      getPermissionsAsync: () => Promise.resolve(mockPush.permission),
      requestPermissionsAsync: () => {
        mockPush.permission = { granted: mockPush.answer, canAskAgain: false };
        return Promise.resolve(mockPush.permission);
      },
      setNotificationChannelAsync: () => Promise.resolve(null),
      getExpoPushTokenAsync: () => Promise.resolve({ type: 'expo', data: 'ExponentPushToken[device-1]' }),
      unregisterForNotificationsAsync: () => mockPush.unregister(),
      getLastNotificationResponse: () => mockPush.last,
      clearLastNotificationResponse: () => {
        mockPush.last = null;
      },
      addNotificationResponseReceivedListener: (listener: (response: Response) => void) => {
        mockPush.tap = listener;
        return { remove: () => undefined };
      },
    });
  },
}));

const CONVERSATION = '0193f0a0-0000-7000-8000-0000000000c1';
const tapped = (data: unknown): Response => ({ notification: { request: { content: { data } } } });
let fetchMock: FetchMock;

const sentTo = (path: string) =>
  fetchMock.mock.calls.findIndex(([input]) => (input as string).endsWith(path));

beforeEach(async () => {
  resetMock();
  await AsyncStorage.clear();
  jest.replaceProperty(Platform, 'OS', 'android');
  mockConfig.extra = { eas: { projectId: 'project-1' } };
  mockPush.permission = { granted: true, canAskAgain: true };
  mockPush.answer = true;
  mockPush.last = null;
  mockPush.tap = null;
  fetchMock = installFetch();
  fetchMock.mockImplementation((input) =>
    Promise.resolve((input as string).endsWith('/me') ? json(200, ME) : noContent()),
  );
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.mocked(isRunningInExpoGo).mockReturnValue(false);
});

describe('registering the device', () => {
  it('tells the server its token once somebody is signed in', async () => {
    await saveToken('session-1');
    await renderWithProviders(<PushNotifications />);
    await waitFor(() => {
      expect(sentTo('/me/push-tokens')).toBeGreaterThan(0);
    });
    expect(bodyOf(fetchMock, sentTo('/me/push-tokens'))).toEqual({
      token: 'ExponentPushToken[device-1]',
      platform: 'android',
    });
  });

  it.each([
    ['Expo Go on an iPhone', () => jest.replaceProperty(Platform, 'OS', 'ios')],
    ['Expo Go on Android', () => jest.mocked(isRunningInExpoGo).mockReturnValue(true)],
    [
      'a build without an EAS project',
      () => {
        mockConfig.extra = {};
      },
    ],
  ])('does nothing, without an error, in %s', async (_, arrange) => {
    arrange();
    await registerPush('session-1');
    expect(await shouldAskForPush()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    // Loading it alone would already throw in Expo Go on Android.
    expect(mockPush.loaded).not.toHaveBeenCalled();
  });

  it('waits for the permission and survives being offline', async () => {
    mockPush.permission = { granted: false, canAskAgain: true };
    await registerPush('session-1');
    expect(fetchMock).not.toHaveBeenCalled();
    mockPush.permission = { granted: true, canAskAgain: true };
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await expect(registerPush('session-1')).resolves.toBeUndefined();
  });
});

describe('signing out', () => {
  function SignOut() {
    const session = useSession();
    return (
      <Pressable testID="out" onPress={() => void session.signOut()}>
        <Text>{session.state.status}</Text>
      </Pressable>
    );
  }

  async function signOut() {
    await saveToken('session-1');
    await registerPush('session-1');
    await renderWithProviders(<SignOut />);
    await waitFor(() => {
      expect(screen.getByText('signedIn')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('out'));
    await waitFor(() => {
      expect(sentTo('/auth/logout')).toBeGreaterThan(0);
    });
  }

  it('takes the device from the account', async () => {
    await signOut();
    expect(bodyOf(fetchMock, sentTo('/auth/logout'))).toEqual({ pushToken: 'ExponentPushToken[device-1]' });
    expect(mockPush.unregister).not.toHaveBeenCalled();
  });

  /** Its methods are mocks already, which `restoreAllMocks` would leave broken for the tests after this. */
  async function whileFailing(method: 'getItem' | 'removeItem', run: () => Promise<void>) {
    const works = AsyncStorage[method];
    Object.assign(AsyncStorage, { [method]: () => Promise.reject(new Error('storage is broken')) });
    try {
      await run();
    } finally {
      Object.assign(AsyncStorage, { [method]: works });
    }
  }

  it('reaches the server also when the storage cannot be read', async () => {
    await whileFailing('getItem', signOut);
    expect(bodyOf(fetchMock, sentTo('/auth/logout'))).toEqual({});
    // Which token to forget the server was not told: the device gives it up itself.
    await waitFor(() => {
      expect(mockPush.unregister).toHaveBeenCalled();
    });
  });

  it('gives up the token also when it cannot be erased from the storage', async () => {
    await whileFailing('removeItem', signOut);
    expect(bodyOf(fetchMock, sentTo('/auth/logout'))).toEqual({ pushToken: 'ExponentPushToken[device-1]' });
  });

  it('switches pushes off on the device if the server cannot be told', async () => {
    fetchMock.mockImplementation((input) => {
      if ((input as string).endsWith('/auth/logout')) return Promise.reject(new TypeError('offline'));
      return Promise.resolve((input as string).endsWith('/me') ? json(200, ME) : noContent());
    });
    await signOut();
    await waitFor(() => {
      expect(mockPush.unregister).toHaveBeenCalled();
    });
  });
});

describe('a changed password', () => {
  it('registers this device again: the server has forgotten all of them', async () => {
    await saveToken('session-1');
    await renderWithProviders(
      <>
        <PushNotifications />
        <ChangePasswordScreen />
      </>,
    );
    const registrations = () =>
      fetchMock.mock.calls.filter(([input]) => (input as string).endsWith('/me/push-tokens'));
    await waitFor(() => {
      expect(registrations()).toHaveLength(1);
    });
    await fireEvent.changeText(screen.getByTestId('password-current'), 'Stare-Heslo-1');
    await fireEvent.changeText(screen.getByTestId('password-new'), 'Nove-Heslo-Na-Kole-7');
    await fireEvent.press(screen.getByTestId('password-submit'));
    await waitFor(() => {
      expect(registrations()).toHaveLength(2);
    });
    const paths = fetchMock.mock.calls.map(([input]) => new URL(input as string).pathname);
    expect(paths.lastIndexOf('/api/v1/me/push-tokens')).toBeGreaterThan(
      paths.indexOf('/api/v1/auth/password/change'),
    );
    expect((registrations()[1]?.[1]?.headers as Record<string, string>).authorization).toBe(
      'Bearer session-1',
    );
  });

  it('leaves the registration alone when the change is refused', async () => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        (input as string).endsWith('/me') ? json(200, ME) : apiError(422, 'invalid_credentials'),
      ),
    );
    await saveToken('session-1');
    await renderWithProviders(<ChangePasswordScreen />);
    await fireEvent.changeText(screen.getByTestId('password-current'), 'Spatne-Heslo-1');
    await fireEvent.changeText(screen.getByTestId('password-new'), 'Nove-Heslo-Na-Kole-7');
    await fireEvent.press(screen.getByTestId('password-submit'));
    await waitFor(() => {
      expect(screen.getByText('Nesprávné heslo.')).toBeOnTheScreen();
    });
    expect(sentTo('/me/push-tokens')).toBe(-1);
  });
});

describe('a tapped notification', () => {
  it('opens its screen, also when it has started the app, and only once', async () => {
    mockPush.last = tapped({ type: 'message.created', conversationId: CONVERSATION });
    await saveToken('session-1');
    await renderWithProviders(<PushNotifications />);
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/chat/[conversationId]',
        params: { conversationId: CONVERSATION },
      });
    });
    expect(mockPush.last).toBeNull();
    mockPush.tap?.(tapped({ type: 'ai_check.updated', listingId: CONVERSATION }));
    expect(mockRouter.push).toHaveBeenLastCalledWith({
      pathname: '/sell/result/[listingId]',
      params: { listingId: CONVERSATION },
    });
    mockPush.tap?.(tapped({ type: 'order.updated', orderId: CONVERSATION, role: 'seller' }));
    expect(mockRouter.push).toHaveBeenLastCalledWith({
      pathname: '/account/sales/[id]',
      params: { id: CONVERSATION },
    });
    mockPush.tap?.(tapped({ type: 'order.updated', orderId: CONVERSATION, role: 'buyer' }));
    expect(mockRouter.push).toHaveBeenLastCalledWith({
      pathname: '/account/orders/[id]',
      params: { id: CONVERSATION },
    });
    mockPush.tap?.(tapped({ type: 'payout.updated' }));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/account/wallet');
  });

  it('leads nowhere with data that is not ours', () => {
    for (const data of [
      undefined,
      {},
      { type: 'message.created' },
      { type: 'x', url: 'https://evil.test' },
    ]) {
      expect(hrefOf(data)).toBeNull();
    }
  });
});

describe('the question about notifications', () => {
  it('is asked once, by us before the system, and registers the device', async () => {
    mockPush.permission = { granted: false, canAskAgain: true };
    expect(await shouldAskForPush()).toBe(true);
    await saveToken('session-1');
    await renderWithProviders(<PushPromptSheet reason="check" />);
    expect(screen.getByText('Chcete vědět, až AI dokončí kontrolu?')).toBeOnTheScreen();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    await fireEvent.press(screen.getByTestId('push-allow'));
    await waitFor(() => {
      expect(mockRouter.back).toHaveBeenCalled();
    });
    expect(sentTo('/me/push-tokens')).toBeGreaterThan(0);
    expect(await shouldAskForPush()).toBe(false);
  });

  it('takes «Teď ne» for an answer', async () => {
    mockPush.permission = { granted: false, canAskAgain: true };
    await renderWithProviders(<PushPromptSheet reason="chat" />);
    await fireEvent.press(screen.getByTestId('push-later'));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(await shouldAskForPush()).toBe(false);
    expect(sentTo('/me/push-tokens')).toBe(-1);
  });
});

describe('the switch in U10', () => {
  const setting = () => screen.getByTestId('settings-push');

  async function renderSettings() {
    await saveToken('session-1');
    await renderWithProviders(<SettingsScreen />);
    await waitFor(() => {
      expect(setting()).toBeOnTheScreen();
    });
  }

  it('gives the token up, stays off after a restart, and registers again', async () => {
    await renderSettings();
    await waitFor(() => {
      expect(setting().props.on).toBe(true);
    });
    await fireEvent(setting(), 'valueChange', false);
    await waitFor(() => {
      expect(setting().props.on).toBe(false);
    });
    expect(mockPush.unregister).toHaveBeenCalledTimes(1);
    await registerPush('session-1');
    expect(sentTo('/me/push-tokens')).toBe(-1);

    await fireEvent(setting(), 'valueChange', true);
    await waitFor(() => {
      expect(setting().props.on).toBe(true);
    });
    expect(sentTo('/me/push-tokens')).toBeGreaterThan(0);
  });

  it('opens the settings of the system when only they can allow notifications', async () => {
    mockPush.permission = { granted: false, canAskAgain: false };
    mockPush.answer = false;
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await renderSettings();
    await fireEvent(setting(), 'valueChange', true);
    await waitFor(() => {
      expect(openSettings).toHaveBeenCalledTimes(1);
    });
    expect(setting().props.on).toBe(false);
  });

  it('cannot be used in Expo Go', async () => {
    jest.mocked(isRunningInExpoGo).mockReturnValue(true);
    await renderSettings();
    expect(setting()).toBeDisabled();
    expect(mockPush.loaded).not.toHaveBeenCalled();
  });
});
