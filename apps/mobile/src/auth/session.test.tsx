import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Text } from 'react-native';
import { memory, resetMock } from '../../__mocks__/expo-secure-store';
import { ApiError } from '../api/client';
import { apiError, authSession, installFetch, json, ME, urlOf, type FetchMock } from '../test/api';
import { SessionProvider, useSession, type Session } from './session';

let fetchMock: FetchMock;
/** The provider's API, captured after each render for the test to call. */
const probe: { session: Session | null } = { session: null };

function Probe() {
  const session = useSession();
  useEffect(() => {
    probe.session = session;
  });
  const { state } = session;
  return (
    <Text testID="state">
      {state.status === 'signedIn' ? `signedIn:${state.user?.email ?? 'unknown'}` : state.status}
      {state.status === 'signedOut' && state.end !== null ? `:${state.end}` : ''}
    </Text>
  );
}

async function renderSession() {
  await render(
    <SessionProvider>
      <Probe />
    </SessionProvider>,
  );
}

const TOKEN_KEY = 'solecheck.session-token';

beforeEach(async () => {
  await AsyncStorage.clear();
  resetMock();
  fetchMock = installFetch();
  probe.session = null;
});
afterEach(() => {
  fetchMock.mockReset();
});

describe('SessionProvider', () => {
  it('starts signed out without a stored token', async () => {
    await renderSession();
    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent('signedOut');
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('restores the session with GET /me and the bearer token', async () => {
    memory.set(TOKEN_KEY, 'stored.token');
    fetchMock.mockResolvedValue(json(200, ME));
    await renderSession();
    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent(`signedIn:${ME.email}`);
    });
    const init = fetchMock.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer stored.token');
  });

  it('drops a token the server no longer accepts and marks the session expired', async () => {
    memory.set(TOKEN_KEY, 'revoked.token');
    fetchMock.mockResolvedValue(apiError(401, 'unauthenticated'));
    await renderSession();
    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent('signedOut:expired');
    });
    expect(memory.has(TOKEN_KEY)).toBe(false);
  });

  it('takes the 401 for the answer to a deletion that was never answered', async () => {
    memory.set(TOKEN_KEY, 'revoked.token');
    await AsyncStorage.setItem('account-deletion', 'asked');
    fetchMock.mockResolvedValue(apiError(401, 'unauthenticated'));
    await renderSession();
    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent('signedOut:deleted');
    });
    expect(memory.has(TOKEN_KEY)).toBe(false);
  });

  it('says only once how a session has ended', async () => {
    await renderSession();
    await act(() => probe.session?.signIn(authSession()) ?? Promise.resolve());
    await act(() => probe.session?.expire() ?? Promise.resolve());
    expect(screen.getByTestId('state')).toHaveTextContent('signedOut:expired');
    await act(() => {
      probe.session?.acknowledgeEnd();
    });
    await act(() => probe.session?.expire() ?? Promise.resolve());
    expect(screen.getByTestId('state')).toHaveTextContent(/^signedOut$/);
  });

  it('goes on erasing after the app was closed in the middle of it', async () => {
    await AsyncStorage.setItem('account-deletion', 'asked');
    await renderSession();
    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent('signedOut:deleted');
    });
  });

  it('forgets an unanswered deletion once the account turns out to live', async () => {
    memory.set(TOKEN_KEY, 'stored.token');
    await AsyncStorage.setItem('account-deletion', 'asked');
    fetchMock.mockResolvedValue(json(200, ME));
    await renderSession();
    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent(`signedIn:${ME.email}`);
    });
    expect(await AsyncStorage.getItem('account-deletion')).toBeNull();
  });

  it('stays signed in offline, with the profile still unknown', async () => {
    memory.set(TOKEN_KEY, 'stored.token');
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderSession();
    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent('signedIn:unknown');
    });
    expect(memory.get(TOKEN_KEY)).toBe('stored.token');
  });

  it('stores the token on sign-in and expires on a 401 from any request', async () => {
    await renderSession();
    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent('signedOut');
    });
    await act(() => probe.session?.signIn(authSession()) ?? Promise.resolve());
    expect(memory.get(TOKEN_KEY)).toBe('session-token.signature');
    expect(screen.getByTestId('state')).toHaveTextContent(`signedIn:${ME.email}`);

    await act(async () => {
      await expect(
        probe.session?.withToken(() => Promise.reject(new ApiError(401, 'unauthenticated', 'x'))),
      ).rejects.toBeInstanceOf(ApiError);
    });
    expect(screen.getByTestId('state')).toHaveTextContent('signedOut:expired');
    expect(memory.has(TOKEN_KEY)).toBe(false);
  });

  it('signs out: forgets the token and tells the server', async () => {
    await renderSession();
    await act(() => probe.session?.signIn(authSession()) ?? Promise.resolve());
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await act(() => probe.session?.signOut() ?? Promise.resolve());
    expect(memory.size).toBe(0);
    expect(urlOf(fetchMock)).toContain('/api/v1/auth/logout');
    expect(screen.getByTestId('state')).toHaveTextContent('signedOut');
  });
});
