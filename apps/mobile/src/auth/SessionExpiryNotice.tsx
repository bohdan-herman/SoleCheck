import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AUTH_TEXTS } from '../features/auth/messages';
import { useToast } from '../ui/Toast';
import { useSession } from './session';

/**
 * design.md § 5 (session expired): after a 401 the token is already gone;
 * here the app shows A1 with «Přihlášení vypršelo. Přihlaste se znovu.».
 * Rendered inside the navigator so the router is ready.
 */
export function SessionExpiryNotice() {
  const session = useSession();
  const router = useRouter();
  const toast = useToast();
  const expired = session.state.status === 'signedOut' && session.state.expired;
  useEffect(() => {
    if (!expired) return;
    session.acknowledgeExpiry();
    toast(AUTH_TEXTS.sessionExpired);
    router.push('/auth');
  }, [expired, session, router, toast]);
  return null;
}
