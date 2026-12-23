import { readConfig } from '../config.ts';
import { log } from '../server/security/log.ts';
import { consumeAiChecks, consumeDeadAiChecks } from './ai-checks.ts';
import { consumeNotifications } from './notifications.ts';

/** Preview has queues of its own, named with this suffix (wrangler.jsonc). */
const PREVIEW_SUFFIX = /-preview$/;

export async function handleQueue(batch: MessageBatch, env: Env): Promise<void> {
  // Also refuses a live key of Stripe, as every request does.
  readConfig(env);
  switch (batch.queue.replace(PREVIEW_SUFFIX, '')) {
    case 'ai-checks':
      return consumeAiChecks(batch, env);
    case 'ai-checks-dlq':
      return consumeDeadAiChecks(batch, env);
    case 'notifications':
      return consumeNotifications(batch, env);
    default:
      // A queue this version does not know: retried rather than dropped, so no work is lost.
      log('warn', { event: 'queue_unhandled', queue: batch.queue, count: batch.messages.length });
      batch.retryAll();
  }
}
