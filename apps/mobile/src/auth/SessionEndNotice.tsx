import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AUTH_TEXTS } from '../features/auth/messages';
import { wipeDevice } from '../state/wipe-device';
import { useToast } from '../ui/Toast';
import { forgetDeletion } from './deletion';
import { useSession } from './session';

/**
 * Says how a session has ended without a sign-out; the token is already gone.
 * After a 401 it opens A1 with «Přihlášení vypršelo. Přihlaste se znovu.»
 * (design.md § 5). After the deletion of the account it erases everything of
 * it on this device and opens U1 of a guest (U10). Rendered inside the
 * navigator so the router is ready.
 */
export function SessionEndNotice() {
  const session = useSession();
  const router = useRouter();
  const toast = useToast();
  const client = useQueryClient();
  const end = session.state.status === 'signedOut' ? session.state.end : null;
  useEffect(() => {
    if (end === null) return;
    session.acknowledgeEnd();
    if (end === 'expired') {
      toast(AUTH_TEXTS.sessionExpired);
      router.push('/auth');
      return;
    }
    // Until everything is erased, the next start of the app begins with it again.
    void wipeDevice(client).then(forgetDeletion);
    toast(AUTH_TEXTS.accountDeleted);
    router.dismissTo('/account');
  }, [end, session, router, toast, client]);
  return null;
}
