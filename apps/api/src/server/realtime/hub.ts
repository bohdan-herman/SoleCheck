import type { ServerEvent } from '@solecheck/contracts';
import type { UserHub } from '../../durable/user-hub.ts';
import { errorFields } from '../security/error-code.ts';
import { log } from '../security/log.ts';

/**
 * UserHub as the rest of the server sees it. Nothing here ever throws: what
 * has been committed stays committed, whether or not a phone hears about it.
 */
export type Hub = {
  /** How many devices got the events; 0 also when the hub could not be reached. */
  deliver(userId: string, events: readonly ServerEvent[]): Promise<number>;
  disconnectSession(userId: string, sessionId: string): Promise<void>;
  disconnectAll(userId: string): Promise<void>;
};

/** Closing a revoked session matters more than an event, so it is tried again. */
const DISCONNECT_ATTEMPTS = 3;

export function createHub(namespace: DurableObjectNamespace<UserHub>): Hub {
  const stub = (userId: string) => namespace.get(namespace.idFromName(userId));
  const failed = (event: string, userId: string, error: unknown) => {
    log('error', { event, userId, ...errorFields(error) });
  };

  async function disconnect(userId: string, call: (hub: DurableObjectStub<UserHub>) => Promise<void>) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await call(stub(userId));
        return;
      } catch (error) {
        if (attempt === DISCONNECT_ATTEMPTS) {
          failed('realtime_disconnect_failed', userId, error);
          return;
        }
      }
    }
  }

  return {
    async deliver(userId, events) {
      try {
        return await stub(userId).deliver(events);
      } catch (error) {
        failed('realtime_deliver_failed', userId, error);
        return 0;
      }
    },
    disconnectSession: (userId, sessionId) => disconnect(userId, (hub) => hub.disconnectSession(sessionId)),
    disconnectAll: (userId) => disconnect(userId, (hub) => hub.disconnectAll()),
  };
}
