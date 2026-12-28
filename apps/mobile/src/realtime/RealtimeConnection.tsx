import type { ServerEvent } from '@solecheck/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';
import { createRealtimeTicket } from '../api/chat';
import { useSession } from '../auth/session';
import { visitorKey } from '../features/listing-detail/useListing';
import { useOnline } from '../net/online';
import { deviceId } from './device';
import { applyEvent, catchUp } from './events';
import { RealtimeSocket } from './socket';
import { useRealtimeStatus } from './status';

/** `inactive` is iOS showing something over the app for a moment: the connection stays. */
function useInForeground(): boolean {
  const [state, setState] = useState(AppState.currentState);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', setState);
    return () => {
      subscription.remove();
    };
  }, []);
  return state !== 'background';
}

/**
 * Keeps the WebSocket of whoever is signed in while the app is in front of
 * them, and puts what it says into the cache of server data.
 */
export function RealtimeConnection() {
  const client = useQueryClient();
  const { state, user, refresh, withToken } = useSession();
  const online = useOnline();
  const inForeground = useInForeground();
  const token = state.status === 'signedIn' ? state.token : null;
  const visitor = visitorKey(state);

  const getTicket = useEffectEvent(async () => {
    const device = await deviceId();
    return withToken((sessionToken) => createRealtimeTicket(sessionToken, device));
  });
  const receive = useEffectEvent((event: ServerEvent) => {
    if (event.type === 'hello') void catchUp(client, visitor, withToken);
    else applyEvent(client, visitor, event);
    // Only administrators have queues: somebody has changed our role (AD6).
    if (event.type === 'badges' && user && (event.data.adminQueues !== null) !== (user.role === 'admin')) {
      void refresh();
    }
  });

  const isWanted = token !== null && online && inForeground;
  useEffect(() => {
    if (!isWanted) return;
    const socket = new RealtimeSocket({
      getTicket: () => getTicket(),
      onEvent: (event) => {
        receive(event);
      },
      onConnected: (connected) => {
        useRealtimeStatus.setState({ connected });
      },
    });
    socket.open();
    return () => {
      socket.close();
    };
    // Another token is another session, and its socket belongs to it.
  }, [isWanted, token]);

  return null;
}
