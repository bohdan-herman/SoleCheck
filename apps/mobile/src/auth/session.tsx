import type { AuthSession, Me } from '@solecheck/contracts';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError } from '../api/client';
import { fetchMe, signOutSession } from './api';
import { takePushToken, unregisterDevice } from '../push/notifications';
import { clearPendingIntent } from './pending-intent';
import { clearToken, readToken, saveToken } from './token-store';

/**
 * Who is signed in on this device (architecture.md § 10.1). The bearer token
 * is in SecureStore only; the profile is kept in memory and reloaded with
 * `GET /me` at start. There is no refresh token: any 401 ends the session
 * (`expired`), and the app sends the user to A1 with a toast.
 */
export type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut'; expired: boolean }
  /** `user` is null while the profile could not be loaded (offline at start). */
  | { status: 'signedIn'; token: string; user: Me | null };

export type Session = {
  state: SessionState;
  user: Me | null;
  signIn(session: AuthSession): Promise<void>;
  signOut(): Promise<void>;
  /** A 401 from any request: forget the token and show A1 (design.md § 6.9). */
  expire(): Promise<void>;
  /** The expiry notice has been shown. */
  acknowledgeExpiry(): void;
  setUser(user: Me): void;
  /** Reloads the profile; a 401 expires the session. */
  refresh: () => Promise<void>;
  /** Runs a request with the token; a 401 expires the session and rethrows. */
  withToken: <T>(request: (token: string) => Promise<T>) => Promise<T>;
};

const SessionContext = createContext<Session | null>(null);

function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });

  const expire = useCallback(async () => {
    clearPendingIntent();
    await clearToken();
    setState({ status: 'signedOut', expired: true });
  }, []);

  const loadProfile = useCallback(
    async (token: string) => {
      try {
        const user = await fetchMe(token);
        setState({ status: 'signedIn', token, user });
      } catch (error) {
        if (isUnauthenticated(error)) await expire();
        // Offline or a server error: stay signed in, the profile loads later.
        else
          setState((current) =>
            current.status === 'signedIn' ? current : { status: 'signedIn', token, user: null },
          );
      }
    },
    [expire],
  );

  useEffect(() => {
    let active = true;
    void readToken().then(async (token) => {
      if (!active) return;
      if (token === null) setState({ status: 'signedOut', expired: false });
      else await loadProfile(token);
    });
    return () => {
      active = false;
    };
  }, [loadProfile]);

  const signIn = useCallback(async (session: AuthSession) => {
    await saveToken(session.token);
    setState({ status: 'signedIn', token: session.token, user: session.user });
  }, []);

  const signOut = useCallback(async () => {
    const token = state.status === 'signedIn' ? state.token : null;
    clearPendingIntent();
    await clearToken();
    setState({ status: 'signedOut', expired: false });
    if (token === null) return;
    // Best effort: the device forgets the token either way; an expired session is already gone.
    await signOutSession(token, await takePushToken()).catch(unregisterDevice);
  }, [state]);

  const acknowledgeExpiry = useCallback(() => {
    setState((current) =>
      current.status === 'signedOut' ? { status: 'signedOut', expired: false } : current,
    );
  }, []);

  const setUser = useCallback((user: Me) => {
    setState((current) => (current.status === 'signedIn' ? { ...current, user } : current));
  }, []);

  const refresh = useCallback(async () => {
    if (state.status === 'signedIn') await loadProfile(state.token);
  }, [state, loadProfile]);

  const withToken = useCallback(
    async <T,>(request: (token: string) => Promise<T>): Promise<T> => {
      if (state.status !== 'signedIn') throw new ApiError(401, 'unauthenticated', 'Přihlaste se.');
      try {
        return await request(state.token);
      } catch (error) {
        if (isUnauthenticated(error)) await expire();
        throw error;
      }
    },
    [state, expire],
  );

  const value = useMemo<Session>(
    () => ({
      state,
      user: state.status === 'signedIn' ? state.user : null,
      signIn,
      signOut,
      expire,
      acknowledgeExpiry,
      setUser,
      refresh,
      withToken,
    }),
    [state, signIn, signOut, expire, acknowledgeExpiry, setUser, refresh, withToken],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
