import type { ServerEvent } from '@solecheck/contracts';
import { listingStatusForBuyer } from '@solecheck/domain';
import { withSystemContext } from '../db/request-context.ts';
import { deliverBadges, quietly, type Delivery } from '../notify/delivery.ts';
import { enqueueNotification } from '../notify/job.ts';

/** The most recently used ones; the others see the new status when they load the conversation. */
const MAX_CONVERSATIONS = 100;

/** A listing has changed its status: everybody who talks about it sees it on the card in the chat. */
export function announceListing(delivery: Delivery, listingId: string): Promise<void> {
  return quietly('conversation.updated', async () => {
    const { prisma, hub } = delivery;
    const listing = await withSystemContext(prisma, (tx) =>
      tx.listing.findUnique({
        where: { id: listingId },
        select: {
          status: true,
          sellerId: true,
          conversations: {
            where: { lastMessageAt: { not: null } },
            orderBy: { lastMessageAt: 'desc' },
            take: MAX_CONVERSATIONS,
            select: { id: true, buyerId: true },
          },
        },
      }),
    );
    if (!listing) return;
    const { status, sellerId, conversations } = listing;
    const updated = (conversationId: string, listingStatus: typeof status): ServerEvent => ({
      type: 'conversation.updated',
      data: { conversationId, listingStatus },
    });
    await Promise.all(
      conversations.map(({ id, buyerId }) =>
        hub.deliver(buyerId, [updated(id, listingStatusForBuyer(status))]),
      ),
    );
    const reached = await hub.deliver(
      sellerId,
      conversations.map(({ id }) => updated(id, status)),
    );
    if (reached > 0) await deliverBadges(delivery, sellerId);
  });
}

/**
 * The status of an AI check has changed: P5 of its seller, who may be waiting
 * for it. A result goes out as a push if the app is closed (design.md § 3.4).
 */
export function announceCheck(delivery: Delivery, aiCheckId: string): Promise<void> {
  return quietly('ai_check.updated', async () => {
    const check = await withSystemContext(delivery.prisma, (tx) =>
      tx.aiCheck.findUnique({
        where: { id: aiCheckId },
        select: { status: true, listingId: true, listing: { select: { sellerId: true } } },
      }),
    );
    if (!check) return;
    const { status, listingId, listing } = check;
    const reached = await delivery.hub.deliver(listing.sellerId, [
      { type: 'ai_check.updated', data: { listingId, aiCheckId, status } },
    ]);
    const isResult = status === 'completed' || status === 'needs_review' || status === 'reviewed';
    if (reached === 0 && isResult) {
      await enqueueNotification(delivery.queue, { kind: 'ai_check', aiCheckId, status });
    }
  });
}
