import { giveUpCheck } from '../ai/check.ts';
import { enqueueAiChecks } from '../ai/queue-message.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import type { Delivery } from '../notify/delivery.ts';
import { log } from '../security/log.ts';

/** A message is normally picked up within seconds; after this long it probably never reached the queue. */
export const RESEND_AFTER_MS = 5 * 60_000;
/** One queue batch; the rest waits for the next run. */
const MAX_PER_RUN = 100;

/**
 * Cron: checks whose message got lost between the commit and the queue. Only
 * those never started: one waiting for its retry is `queued` as well, but its
 * message is safe in the queue. A duplicate would do no harm, the consumer
 * takes each queued check once.
 */
export async function resendLostChecks(
  prisma: AppPrismaClient,
  queue: Queue,
  now = new Date(),
): Promise<void> {
  const lost = await withSystemContext(prisma, (tx) =>
    tx.aiCheck.findMany({
      where: { status: 'queued', attempts: 0, createdAt: { lt: new Date(now.getTime() - RESEND_AFTER_MS) } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, listingId: true },
      take: MAX_PER_RUN,
    }),
  );
  if (lost.length === 0) return;
  const sent = await enqueueAiChecks(
    queue,
    lost.map(({ id, listingId }) => ({ aiCheckId: id, listingId })),
  );
  if (sent) log('warn', { event: 'ai_checks_resent', count: lost.length });
}

/** All four attempts with their pauses take under 15 minutes. */
export const STUCK_AFTER_MS = 30 * 60_000;

/**
 * Cron: checks that were started and never finished, because the Worker died
 * in the middle or the retry got lost. A person takes over; asking the model
 * again could go on, and cost, forever.
 */
export async function giveUpStuckChecks(delivery: Delivery, now = new Date()): Promise<void> {
  const stuck = await withSystemContext(delivery.prisma, (tx) =>
    tx.aiCheck.findMany({
      where: {
        status: { in: ['queued', 'running'] },
        attempts: { gt: 0 },
        createdAt: { lt: new Date(now.getTime() - STUCK_AFTER_MS) },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, listingId: true },
      take: MAX_PER_RUN,
    }),
  );
  for (const { id, listingId } of stuck) await giveUpCheck(delivery, { aiCheckId: id, listingId });
}
