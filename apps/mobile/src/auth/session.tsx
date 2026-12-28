import type { AuthSession, DeleteMeInput, Me } from '@solecheck/contracts';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError } from '../api/client';
import { deleteOwnAccount, fetchMe, signOutSession } from './api';
import { forgetDeletion, isDeletionUnanswered, isLostAnswer, rememberDeletion } from './deletion';
import { takePushToken, unregisterDevice } from '../push/notifications';
import { clearPendingIntent } from './pending-intent';
import { clearToken, readToken, saveToken } from './token-store';

/**
 * Who is signed in on this device (architecture.md § 10.1). The bearer token
 * is in SecureStore only; the profile is kept in memory and reloaded with
 * `GET /me` at start. There is no refresh token: any 401 ends the session
 * (`expired`), and the app sends the user to A1 with a toast.
 */
/** Why a session has ended without the user signing out; the app still has to say so. */
export type SessionEnd = 'expired' | 'deleted';

export type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut'; end: SessionEnd | null }
  /** `user` is null while the profile could not be loaded (offline at start). */
  | { status: 'signedIn'; token: string; user: Me | null };

export type Session = {
  state: SessionState;
  user: Me | null;
  signIn(session: AuthSession): Promise<void>;
  signOut(): Promise<void>;
  /** A 401 from any request: forget the token and show A1 (design.md § 6.9). */
  expire(): Promise<void>;
  /**
   * Deletes the account (U10). Resolves when it is gone, also when only its
   * answer got lost; otherwise throws why it is still there, or why nobody knows.
   */
  deleteAccount(input: DeleteMeInput): Promise<void>;
  /** The user has been told how the session ended. */
  acknowledgeEnd(): void;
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

/** Whether the account has been deleted although nobody has said so; false also when nobody can tell. */
async function isGone(token: string): Promise<boolean> {
  try {
    await fetchMe(token);
    await forgetDeletion();
    return false;
  } catch (error) {
    return isUnauthenticated(error);
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });

  const end = useCallback(async (reason: SessionEnd) => {
    clearPendingIntent();
    await clearToken();
    // Several requests can learn it at once, e.g. the WebSocket together with the deletion itself; it is said once.
    setState((current) => (current.status === 'signedOut' ? current : { status: 'signedOut', end: reason }));
  }, []);

  /** A 401 answers also a deletion nobody has heard of since: the account is gone. */
  const expire = useCallback(async () => end((await isDeletionUnanswered()) ? 'deleted' : 'expired'), [end]);

  const loadProfile = useCallback(
    async (token: string) => {
      try {
        const user = await fetchMe(token);
        await forgetDeletion();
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
      if (token !== null) await loadProfile(token);
      // The app was closed before it could erase what the account has left here.
      else setState({ status: 'signedOut', end: (await isDeletionUnanswered()) ? 'deleted' : null });
    });
    return () => {
      active = false;
    };
  }, [loadProfile]);

  const signIn = useCallback(async (session: AuthSession) => {
    await forgetDeletion();
    await saveToken(session.token);
    setState({ status: 'signedIn', token: session.token, user: session.user });
  }, []);

  const signOut = useCallback(async () => {
    const token = state.status === 'signedIn' ? state.token : null;
    clearPendingIntent();
    await forgetDeletion();
    await clearToken();
    setState({ status: 'signedOut', end: null });
    if (token === null) return;
    // Best effort: the device forgets the token either way; an expired session is already gone.
    await signOutSession(token, await takePushToken()).catch(unregisterDevice);
  }, [state]);

  const acknowledgeEnd = useCallback(() => {
    setState((current) => (current.status === 'signedOut' ? { status: 'signedOut', end: null } : current));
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

  const deleteAccount = useCallback(
    async (input: DeleteMeInput) => {
      if (state.status !== 'signedIn') throw new ApiError(401, 'unauthenticated', 'Přihlaste se.');
      const { token } = state;
      const wasUnanswered = await isDeletionUnanswered();
      await rememberDeletion();
      try {
        await deleteOwnAccount(token, input);
      } catch (error) {
        if (isLostAnswer(error)) {
          if (await isGone(token)) return end('deleted');
        } else if (isUnauthenticated(error)) {
          // An earlier attempt has worked after all; without one the session has just expired.
          if (wasUnanswered) return end('deleted');
          await forgetDeletion();
          await end('expired');
        } else {
          await forgetDeletion();
        }
        throw error;
      }
      return end('deleted');
    },
    [state, end],
  );

  const value = useMemo<Session>(
    () => ({
      state,
      user: state.status === 'signedIn' ? state.user : null,
      signIn,
      signOut,
      expire,
      deleteAccount,
      acknowledgeEnd,
      setUser,
      refresh,
      withToken,
    }),
    [state, signIn, signOut, expire, deleteAccount, acknowledgeEnd, setUser, refresh, withToken],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
