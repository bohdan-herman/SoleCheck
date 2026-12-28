import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { installFetch, json, ME, noContent, type FetchMock } from '../../test/api';
import { usePreferences } from '../../state/preferences';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { SettingsScreen } from './SettingsScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.1.0' } } }));

let fetchMock: FetchMock;

beforeEach(() => {
  usePreferences.setState(usePreferences.getInitialState(), true);
  resetMock();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
});
afterEach(() => {
  jest.restoreAllMocks();
});

async function renderSignedIn() {
  memory.set('solecheck.session-token', 'stored.token');
  fetchMock.mockResolvedValue(json(200, ME));
  await renderWithProviders(<SettingsScreen />);
  await waitFor(() => {
    expect(screen.getByTestId('settings-sign-out')).toBeOnTheScreen();
  });
}

describe('U10 Nastavení', () => {
  it('signs out after confirmation and goes back to Účet', async () => {
    await renderSignedIn();
    const alert = jest.spyOn(Alert, 'alert');
    await fireEvent.press(screen.getByTestId('settings-sign-out'));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    fetchMock.mockResolvedValue(noContent());
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
    await waitFor(() => {
      expect(mockRouter.dismissTo).toHaveBeenCalledWith('/account');
    });
    expect(memory.size).toBe(0);
  });

  it('opens the deletion of the account; a guest has nothing to sign out of or to delete', async () => {
    await renderSignedIn();
    await fireEvent.press(screen.getByTestId('settings-delete'));
    expect(mockRouter.push).toHaveBeenCalledWith('/account/delete');
    await screen.unmount();
    memory.clear();
    await renderWithProviders(<SettingsScreen />);
    expect(screen.queryByTestId('settings-sign-out')).toBeNull();
    expect(screen.queryByTestId('settings-delete')).toBeNull();
  });

  it('changes the theme and the sizes of this device', async () => {
    await renderSignedIn();
    expect(screen.getByRole('radio', { name: 'Podle systému' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Tmavý' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'US' }));
    expect(screen.getByRole('radio', { name: 'Tmavý' })).toBeChecked();
    expect(usePreferences.getState()).toMatchObject({ theme: 'dark', sizeSystem: 'US' });
  });

  it('opens the legal texts and says the version', async () => {
    await renderSignedIn();
    await fireEvent.press(screen.getByTestId('settings-terms'));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/legal/terms');
    await fireEvent.press(screen.getByTestId('settings-privacy'));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/legal/privacy');
    expect(screen.getByTestId('settings-version')).toHaveTextContent('SoleCheck 0.1.0');
  });

  it('explains on an iPhone why there is no switch for notifications', async () => {
    await renderSignedIn();
    expect(screen.getByText('Na iPhonu se novinky zobrazí, když máte aplikaci otevřenou.')).toBeOnTheScreen();
    expect(screen.queryByTestId('settings-push')).toBeNull();
  });
});
