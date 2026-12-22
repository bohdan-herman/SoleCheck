import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AuthSession } from '@solecheck/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import type * as GoogleModule from '../../auth/google';
import { GoogleSignInFailed } from '../../auth/google';
import { setPendingIntent, takePendingIntent } from '../../auth/pending-intent';
import { apiError, authSession, installFetch, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import LoginRequiredSheet from '../../../app/login-required';
import { AccountScreen } from '../account/AccountScreen';
import { GoogleSignInButton } from './GoogleSignInButton';
import { GuestGate } from './GuestGate';
import { LoginScreen } from './LoginScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ reason: 'buy' }),
}));

const mockSignIn = jest.fn<() => Promise<AuthSession | null>>();
jest.mock('../../auth/google', () => {
  const actual = jest.requireActual<typeof GoogleModule>('../../auth/google');
  return { ...actual, signInWithGoogle: () => mockSignIn() };
});

let fetchMock: FetchMock;

beforeEach(() => {
  resetMock();
  takePendingIntent();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
  mockSignIn.mockReset();
});
afterEach(() => {
  fetchMock.mockReset();
});

describe('«Pokračovat přes Google»', () => {
  it('signs in, stores the token and runs the pending action', async () => {
    setPendingIntent({ reason: 'chat', href: '/chat/new' });
    mockSignIn.mockResolvedValue(authSession({ providers: ['google'] }));
    await renderWithProviders(<GoogleSignInButton />);
    await fireEvent.press(screen.getByTestId('google-sign-in'));
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith('/chat/new');
    });
    expect(memory.get('solecheck.session-token')).toBe('session-token.signature');
  });

  it('shows nothing when the user closes the browser', async () => {
    mockSignIn.mockResolvedValue(null);
    await renderWithProviders(<GoogleSignInButton />);
    await fireEvent.press(screen.getByTestId('google-sign-in'));
    await waitFor(() => {
      expect(screen.getByTestId('google-sign-in')).not.toBeDisabled();
    });
    expect(screen.queryByTestId('google-error')).toBeNull();
    expect(memory.size).toBe(0);
  });

  it('explains an unverified password account and leads to a new password', async () => {
    mockSignIn.mockRejectedValue(new GoogleSignInFailed('email_not_verified'));
    await renderWithProviders(<GoogleSignInButton />);
    await fireEvent.press(screen.getByTestId('google-sign-in'));
    await waitFor(() => {
      expect(screen.getByTestId('google-error')).toHaveTextContent(
        /^Účet s tímto e-mailem už existuje, ale e-mail není ověřený\. Přihlaste se e-mailem a heslem, nebo si nastavte nové heslo\./,
      );
    });
    await fireEvent.press(screen.getByTestId('google-new-password'));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/forgot');
  });

  it('shows the general text when the bridge fails', async () => {
    mockSignIn.mockRejectedValue(new GoogleSignInFailed());
    await renderWithProviders(<GoogleSignInButton />);
    await fireEvent.press(screen.getByTestId('google-sign-in'));
    await waitFor(() => {
      expect(screen.getByTestId('google-error')).toHaveTextContent(
        'Přihlášení přes Google se nezdařilo. Zkuste to znovu.',
      );
    });
    expect(screen.queryByTestId('google-new-password')).toBeNull();
  });
});

describe('consent before a Google account is created (design.md § 6.1)', () => {
  const guestTab = (
    <GuestGate title="Prodat" reason="sell" testID="guest">
      <></>
    </GuestGate>
  );

  it.each([
    ['A0', <LoginRequiredSheet key="a0" />],
    ['A1', <LoginScreen key="a1" />],
    ['U1 for a guest', <AccountScreen key="u1" />],
    ['guest tabs Prodat and Zprávy', guestTab],
  ])('is on %s without any tap, with both documents linked', async (_name, ui) => {
    await renderWithProviders(ui);
    await waitFor(() => {
      expect(screen.getByTestId('google-consent')).toHaveTextContent(
        'Pokud ještě nemáte účet, přihlášením přes Google ho vytvoříte a souhlasíte s Obchodními podmínkami a Zásadami ochrany osobních údajů.',
      );
    });
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveStyle({ textDecorationLine: 'underline' });
    await fireEvent.press(screen.getByText('Obchodními podmínkami'));
    expect(mockRouter.push).toHaveBeenCalledWith('/legal/terms');
    await fireEvent.press(screen.getByText('Zásadami ochrany osobních údajů'));
    expect(mockRouter.push).toHaveBeenCalledWith('/legal/privacy');
  });

  it('is missing only from the hint that the account already uses Google', async () => {
    await renderWithProviders(<LoginScreen />);
    fetchMock.mockResolvedValueOnce(apiError(422, 'google_account'));
    await fireEvent.changeText(screen.getByTestId('login-email'), 'jana@example.test');
    await fireEvent.changeText(screen.getByTestId('login-password'), 'Nejake-Heslo-1');
    await fireEvent.press(screen.getByTestId('login-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('login-error')).toBeOnTheScreen();
    });
    expect(screen.getAllByTestId('google-sign-in')).toHaveLength(2);
    expect(screen.getAllByTestId('google-consent')).toHaveLength(1);
  });
});
