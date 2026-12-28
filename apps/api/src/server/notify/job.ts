import { z } from 'zod';
import { log } from '../security/log.ts';

/**
 * One message of the `notifications` queue: ids only, no names and no texts.
 * What to write, and whether it still makes sense, is decided when it is sent.
 */
export const NotificationJob = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('message'), messageId: z.uuid(), recipientId: z.uuid() }),
  z.object({
    kind: z.literal('ai_check'),
    aiCheckId: z.uuid(),
    /** If the check has moved on in the meantime, its next status has a notification of its own. */
    status: z.enum(['completed', 'needs_review', 'reviewed']),
  }),
  z.object({
    kind: z.literal('order'),
    orderId: z.uuid(),
    /** `sold` is for the seller; `shipped` and `refunded`, the money coming back, are for the buyer. */
    event: z.enum(['sold', 'shipped', 'refunded']),
  }),
  /** To the owner of the payout; both are the end of it, so the news stays true. */
  z.object({ kind: z.literal('payout'), payoutId: z.uuid(), status: z.enum(['paid', 'rejected']) }),
]);
export type NotificationJob = z.infer<typeof NotificationJob>;

export type NotificationQueue = Pick<Queue, 'send'>;

/** A notification that could not be queued is only logged: the change it is about is saved. */
export async function enqueueNotification(queue: NotificationQueue, job: NotificationJob): Promise<void> {
  try {
    await queue.send(job);
  } catch {
    log('error', { event: 'notification_enqueue_failed', reason: job.kind });
  }
}
