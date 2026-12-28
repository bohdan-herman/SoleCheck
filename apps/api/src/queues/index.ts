import { readConfig } from '../config.ts';
import { errorFields } from '../server/security/error-code.ts';
import { log } from '../server/security/log.ts';
import { consumeAiChecks, consumeDeadAiChecks } from './ai-checks.ts';
import { consumeNotifications } from './notifications.ts';

/** Preview has queues of its own, named with this suffix (wrangler.jsonc). */
const PREVIEW_SUFFIX = /-preview$/;

/** For errors that no message is to blame for: the configuration, or the database being away. */
const FAILED_RETRY_SECONDS = 60;

/**
 * Nothing leaves this handler: Cloudflare would log the whole error, with a
 * message that can quote rows (architecture.md § 13.5). Messages already
 * acknowledged or sent for another try stay as they are.
 */
export async function handleQueue(batch: MessageBatch, env: Env): Promise<void> {
  try {
    await consume(batch, env);
  } catch (error) {
    log('error', {
      event: 'queue_failed',
      queue: batch.queue,
      count: batch.messages.length,
      ...errorFields(error),
    });
    batch.retryAll({ delaySeconds: FAILED_RETRY_SECONDS });
  }
}

async function consume(batch: MessageBatch, env: Env): Promise<void> {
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
