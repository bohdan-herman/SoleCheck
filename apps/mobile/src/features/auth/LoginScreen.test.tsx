import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { setPendingIntent } from '../../auth/pending-intent';
import { apiError, authSession, bodyOf, installFetch, json, urlOf, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { LoginScreen } from './LoginScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let mockOnline = true;
jest.mock('expo-network', () => ({
  useNetworkState: () => ({ isConnected: mockOnline, isInternetReachable: mockOnline }),
}));

let fetchMock: FetchMock;

beforeEach(() => {
  resetMock();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
});
afterEach(() => {
  fetchMock.mockReset();
});

async function fillAndSubmit(email: string, password: string) {
  await renderWithProviders(<LoginScreen />);
  await fireEvent.changeText(screen.getByTestId('login-email'), email);
  await fireEvent.changeText(screen.getByTestId('login-password'), password);
  await fireEvent.press(screen.getByTestId('login-submit'));
}

describe('A1 Přihlášení', () => {
  it('validates with the shared schema before calling the server', async () => {
    await fillAndSubmit('jana', '');
    expect(screen.getByText('Zadejte platný e-mail.')).toBeOnTheScreen();
    expect(screen.getByText('Zadejte heslo.')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signs in, stores the token and runs the pending action', async () => {
    setPendingIntent({ reason: 'sell', href: '/sell/model' });
    fetchMock.mockResolvedValue(json(200, authSession()));
    await fillAndSubmit(' jana@example.test ', 'Modre-Tenisky-42');
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith('/sell/model');
    });
    expect(urlOf(fetchMock)).toBe('https://api.example.test/api/v1/auth/login');
    expect(bodyOf(fetchMock)).toEqual({ email: 'jana@example.test', password: 'Modre-Tenisky-42' });
    expect(memory.get('solecheck.session-token')).toBe('session-token.signature');
    expect(mockRouter.dismissAll).toHaveBeenCalled();
  });

  it('reminds an unverified user to verify, and sends a pending sale to A6', async () => {
    setPendingIntent({ reason: 'sell', href: '/sell/model' });
    fetchMock.mockResolvedValue(json(200, authSession({ emailVerified: false })));
    await fillAndSubmit('jana@example.test', 'Modre-Tenisky-42');
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Ověřte prosím e-mail, než začnete nakupovat nebo prodávat.',
      );
    });
    expect(mockRouter.push).toHaveBeenCalledWith('/verify-required');
  });

  it.each([
    ['invalid_credentials', 401, {}, 'Nesprávný e-mail nebo heslo.'],
    ['google_account', 401, {}, 'Tento účet používá přihlášení přes Google.'],
    ['rate_limited', 429, { 'retry-after': '60' }, 'Příliš mnoho pokusů. Zkuste to za 1 min.'],
  ])('shows %s as its own Czech text', async (code, status, headers, text) => {
    fetchMock.mockResolvedValue(apiError(status, code, headers));
    await fillAndSubmit('jana@example.test', 'Spatne-Heslo-1');
    await waitFor(() => {
      expect(screen.getByTestId('login-error')).toHaveTextContent(text, { exact: false });
    });
    expect(memory.size).toBe(0);
    // google_account offers the Google button right in the banner (design.md A1).
    const googleButtons = screen.getAllByTestId('google-sign-in');
    expect(googleButtons).toHaveLength(code === 'google_account' ? 2 : 1);
  });

  it('keeps the input when the network fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await fillAndSubmit('jana@example.test', 'Modre-Tenisky-42');
    await waitFor(() => {
      expect(screen.getByTestId('login-error')).toHaveTextContent(/Nepodařilo se spojit se serverem/);
    });
    expect(screen.getByTestId('login-email').props.value).toBe('jana@example.test');
  });
});

describe('offline', () => {
  it('disables sign-in with «Vyžaduje připojení»', async () => {
    mockOnline = false;
    try {
      await renderWithProviders(<LoginScreen />);
      expect(screen.getByTestId('login-submit')).toBeDisabled();
      expect(screen.getByText('Vyžaduje připojení')).toBeOnTheScreen();
    } finally {
      mockOnline = true;
    }
  });
});
