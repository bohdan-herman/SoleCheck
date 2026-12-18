import { log } from '../server/security/log.ts';

/**
 * Queue consumers (architecture.md § 9.2, § 11.2) arrive with M3.5 (ai-checks
 * and its DLQ) and M4.4 (notifications). Until then nothing produces messages;
 * should one arrive, it is retried rather than dropped, so no work is lost.
 */
export function handleQueue(batch: MessageBatch): void {
  log('warn', { event: 'queue_unhandled', queue: batch.queue, count: batch.messages.length });
  batch.retryAll();
}
