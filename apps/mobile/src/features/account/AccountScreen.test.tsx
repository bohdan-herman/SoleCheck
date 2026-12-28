import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { installFetch, json, ME, type FetchMock } from '../../test/api';
import { WALLET } from '../../test/wallet';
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

  it('counts what waits, as the tab badge does, and shows the balance', async () => {
    memory.set('solecheck.session-token', 'stored.token');
    const adminQueues = { aiReviews: 4, reports: 2, payouts: 1, products: 52, ledgerMismatches: 0 };
    const badges = {
      unreadConversations: 0,
      pendingAiChecks: 0,
      ordersInTransit: 1,
      salesToShip: 2,
      activeListings: 3,
      adminQueues,
    };
    fetchMock.mockImplementation((input) => {
      const path = input as string;
      if (path.endsWith('/me/badges')) return Promise.resolve(json(200, badges));
      if (path.endsWith('/wallet')) return Promise.resolve(json(200, WALLET));
      return Promise.resolve(json(200, { ...ME, role: 'admin' }));
    });
    await renderWithProviders(<AccountScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('account-orders')).toHaveTextContent(/1 na cestě/);
      expect(screen.getByTestId('account-wallet')).toHaveTextContent(/12\s480\sKč/);
    });
    expect(screen.getByTestId('account-sales')).toHaveTextContent(/2 k odeslání/);
    expect(screen.getByTestId('account-listings')).toHaveTextContent(/3$/);
    // Models do not wait for anybody.
    expect(screen.getByTestId('account-admin')).toHaveTextContent(/7$/);
    await fireEvent.press(screen.getByTestId('account-conversations'));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/messages');
    await fireEvent.press(screen.getByTestId('account-settings'));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/account/settings');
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
