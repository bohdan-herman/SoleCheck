import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AuthSession } from '@solecheck/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import type * as GoogleModule from '../../auth/google';
import { GoogleSignInFailed } from '../../auth/google';
import { setPendingIntent, takePendingIntent } from '../../auth/pending-intent';
import { authSession, installFetch, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { GoogleSignInButton } from './GoogleSignInButton';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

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

  it('shows the design text when the bridge fails', async () => {
    mockSignIn.mockRejectedValue(new GoogleSignInFailed());
    await renderWithProviders(<GoogleSignInButton />);
    await fireEvent.press(screen.getByTestId('google-sign-in'));
    await waitFor(() => {
      expect(screen.getByTestId('google-error')).toHaveTextContent(
        'Přihlášení přes Google se nezdařilo. Zkuste to znovu.',
      );
    });
  });
});
