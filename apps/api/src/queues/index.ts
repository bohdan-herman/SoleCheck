import { log } from '../server/security/log.ts';
import { consumeAiChecks, consumeDeadAiChecks } from './ai-checks.ts';

/** Preview has queues of its own, named with this suffix (wrangler.jsonc). */
const PREVIEW_SUFFIX = /-preview$/;

export async function handleQueue(batch: MessageBatch, env: Env): Promise<void> {
  switch (batch.queue.replace(PREVIEW_SUFFIX, '')) {
    case 'ai-checks':
      return consumeAiChecks(batch, env);
    case 'ai-checks-dlq':
      return consumeDeadAiChecks(batch, env);
    default:
      // `notifications` arrives with M4.4. Nothing produces into it yet; should
      // a message come, it is retried rather than dropped, so no work is lost.
      log('warn', { event: 'queue_unhandled', queue: batch.queue, count: batch.messages.length });
      batch.retryAll();
  }
}
