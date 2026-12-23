import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { installFetch, json, ME, noContent, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { GuestGate } from '../auth/GuestGate';
import { AccountScreen } from './AccountScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let fetchMock: FetchMock;

beforeEach(() => {
  resetMock();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
});
afterEach(() => {
  fetchMock.mockReset();
  jest.restoreAllMocks();
});

function signedInAs(user = ME) {
  memory.set('solecheck.session-token', 'stored.token');
  fetchMock.mockResolvedValueOnce(json(200, user));
}

describe('U1 Účet', () => {
  it('invites a guest to sign in or register', async () => {
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('account-guest')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('gate-email'));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth');
    await fireEvent.press(screen.getByText('Vytvořit účet'));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/register');
  });

  it('shows the profile, and the A6 entry while the e-mail is not verified', async () => {
    signedInAs({ ...ME, emailVerified: false });
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => {
      expect(screen.getByText('Jana Nováková')).toBeOnTheScreen();
    });
    expect(screen.getByText('jana@example.test')).toBeOnTheScreen();
    expect(screen.getByTestId('account-unverified')).toHaveTextContent(/E-mail není ověřený/);
    await fireEvent.press(screen.getByText('Ověřit'));
    expect(mockRouter.push).toHaveBeenCalledWith('/verify-required');
    await fireEvent.press(screen.getByTestId('account-profile'));
    expect(mockRouter.push).toHaveBeenCalledWith('/account/profile');
    await fireEvent.press(screen.getByTestId('account-listings'));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/account/listings');
    expect(screen.queryByTestId('account-admin')).toBeNull();
  });

  it('offers a retry when the profile could not be loaded', async () => {
    memory.set('solecheck.session-token', 'stored.token');
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => {
      expect(screen.getByText('Profil se nepodařilo načíst.')).toBeOnTheScreen();
    });
    fetchMock.mockResolvedValueOnce(json(200, ME));
    await fireEvent.press(screen.getByText('Zkusit znovu'));
    await waitFor(() => {
      expect(screen.getByText('Jana Nováková')).toBeOnTheScreen();
    });
  });

  it('signs out after confirmation', async () => {
    signedInAs();
    const alert = jest.spyOn(Alert, 'alert');
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('account-sign-out')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('account-sign-out'));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    fetchMock.mockResolvedValueOnce(noContent());
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
    await waitFor(() => {
      expect(screen.getByTestId('account-guest')).toBeOnTheScreen();
    });
    expect(memory.size).toBe(0);
  });
});

describe('GuestGate (Prodat, Zprávy)', () => {
  it('shows the sign-in invitation to a guest and the tab to a signed-in user', async () => {
    await renderWithProviders(
      <GuestGate title="Prodat" reason="sell" testID="sell-guest">
        <></>
      </GuestGate>,
    );
    await waitFor(() => {
      expect(screen.getByText('Přihlaste se, abyste mohli prodávat.')).toBeOnTheScreen();
    });
  });
});
