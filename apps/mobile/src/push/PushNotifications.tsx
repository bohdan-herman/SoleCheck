import { PushData } from '@solecheck/contracts';
import { useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { useSession } from '../auth/session';
import { loadNotifications } from './module';
import { pushSupported, registerPush } from './notifications';

/** The screen a notification leads to (design.md § 3.4); null for one this version does not know. */
export function hrefOf(data: unknown): Href | null {
  const parsed = PushData.safeParse(data);
  if (!parsed.success) return null;
  switch (parsed.data.type) {
    case 'message.created':
      return { pathname: '/chat/[conversationId]', params: { conversationId: parsed.data.conversationId } };
    case 'ai_check.updated':
      return { pathname: '/sell/result/[listingId]', params: { listingId: parsed.data.listingId } };
    case 'order.updated': {
      const { role, orderId: id } = parsed.data;
      return { pathname: role === 'seller' ? '/account/sales/[id]' : '/account/orders/[id]', params: { id } };
    }
    case 'payout.updated':
      return '/account/wallet';
  }
}

/** Registers the device of whoever is signed in and opens what a tapped notification is about. */
export function PushNotifications() {
  const router = useRouter();
  const { state } = useSession();
  const token = state.status === 'signedIn' ? state.token : null;

  useEffect(() => {
    if (token !== null) void registerPush(token);
  }, [token]);

  const signedIn = token !== null;
  useEffect(() => {
    if (!signedIn || !pushSupported()) return;
    let active = true;
    let remove: (() => void) | undefined;
    void loadNotifications().then((notifications) => {
      if (!active) return;
      const open = (response: { notification: { request: { content: { data?: unknown } } } }) => {
        const href = hrefOf(response.notification.request.content.data);
        // Once: otherwise the next start would open it again.
        notifications.clearLastNotificationResponse();
        if (href) router.push(href);
      };
      // The tap that has started the app came before anybody could listen.
      const last = notifications.getLastNotificationResponse();
      if (last) open(last);
      const subscription = notifications.addNotificationResponseReceivedListener(open);
      remove = () => {
        subscription.remove();
      };
    });
    return () => {
      active = false;
      remove?.();
    };
  }, [signedIn, router]);

  return null;
}
