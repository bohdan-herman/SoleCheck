import { z } from 'zod';
import { log } from '../security/log.ts';

/** One message of the `ai-checks` queue: ids only, everything else is read when the check runs. */
export const AiCheckMessage = z.object({ aiCheckId: z.uuid(), listingId: z.uuid() });
export type AiCheckMessage = z.infer<typeof AiCheckMessage>;

/**
 * Sends checks to the queue, after their rows have been committed. A failure
 * is no error for the seller: the row waits as `queued` and Cron sends it
 * again (architecture.md § 9.2, plan.md M3.4).
 */
export async function enqueueAiChecks(queue: Queue, checks: readonly AiCheckMessage[]): Promise<boolean> {
  if (checks.length === 0) return true;
  try {
    await queue.sendBatch(checks.map((body) => ({ body })));
    return true;
  } catch {
    log('error', { event: 'ai_check_enqueue_failed', count: checks.length });
    return false;
  }
}
