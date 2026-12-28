import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { installFetch, json, ME, noContent, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { SettingsScreen } from './SettingsScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let fetchMock: FetchMock;

beforeEach(() => {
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
});
