import type { Me } from '@solecheck/contracts';
import { useRouter, type ImperativeRouter } from 'expo-router';
import { useCallback } from 'react';
import { setPendingIntent, takePendingIntent, type GateReason } from './pending-intent';
import { useSession } from './session';

/**
 * The gates of design.md § 3.3. `requireVerifiedUser(reason, href)` answers
 * true when the action may run now; otherwise it remembers the action and
 * opens A0 (guest) or A6 (e-mail not verified), and the action runs after.
 */
export function useAuthGate(): (reason: GateReason, href: string) => boolean {
  const session = useSession();
  const router = useRouter();
  return useCallback(
    (reason, href) => {
      if (session.state.status !== 'signedIn') {
        setPendingIntent({ reason, href });
        router.push({ pathname: '/login-required', params: { reason } });
        return false;
      }
      if (session.user && !session.user.emailVerified) {
        setPendingIntent({ reason, href });
        router.push('/verify-required');
        return false;
      }
      return true;
    },
    [session, router],
  );
}

/**
 * After sign-in or verification: close the auth modals and run the pending
 * action. An action that needs a verified e-mail goes through A6 first.
 */
export function continueAfterAuth(router: ImperativeRouter, user: Me): void {
  if (router.canDismiss()) router.dismissAll();
  const intent = takePendingIntent();
  if (!intent) return;
  if (!user.emailVerified) {
    setPendingIntent(intent);
    router.push('/verify-required');
    return;
  }
  router.push(intent.href);
}
