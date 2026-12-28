import type { Badges, UserRole } from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';

const Unread = z.tuple([z.object({ count: z.number().int() })]);

/** Through the two indexes of `conversations` and the partial one of unread messages (0007). */
export function buildUnreadConversations(userId: string): Prisma.Sql {
  const side = (column: Prisma.Sql) => Prisma.sql`
    (select count(*) from public.conversations c
     where ${column} = ${userId}::uuid and exists (
       select 1 from public.messages m
       where m.conversation_id = c.id and m.sender_id <> ${userId}::uuid and m.read_at is null))`;
  return Prisma.sql`select (${side(Prisma.sql`c.buyer_id`)} + ${side(Prisma.sql`c.seller_id`)})::int as count`;
}

/** Without reports of the admin's own messages, as in the queue itself (server/admin/reports.ts). */
async function adminQueues(tx: Tx, userId: string): Promise<NonNullable<Badges['adminQueues']>> {
  const lastNight = await tx.ledgerCheck.findFirst({
    orderBy: { night: 'desc' },
    select: { mismatches: true },
  });
  return {
    aiReviews: await tx.aiCheck.count({ where: { status: 'needs_review' } }),
    reports: await tx.messageReport.count({
      where: { status: 'open', message: { senderId: { not: userId } } },
    }),
    payouts: await tx.payoutRequest.count({ where: { status: { in: ['requested', 'approved'] } } }),
    products: await tx.product.count(),
    ledgerMismatches: lastNight?.mismatches ?? 0,
  };
}

/** `GET /me/badges`. Every count names its user: an admin's RLS would let through everybody's rows. */
export async function getBadges(tx: Tx, userId: string, role: UserRole): Promise<Badges> {
  const [{ count }] = Unread.parse(await tx.$queryRaw(buildUnreadConversations(userId)));
  return {
    unreadConversations: count,
    salesToShip: await tx.order.count({ where: { sellerId: userId, status: 'new', paymentStatus: 'paid' } }),
    ordersInTransit: await tx.order.count({ where: { buyerId: userId, status: 'shipped' } }),
    activeListings: await tx.listing.count({ where: { sellerId: userId, status: 'active' } }),
    pendingAiChecks: await tx.listing.count({ where: { sellerId: userId, status: 'checking' } }),
    adminQueues: role === 'admin' ? await adminQueues(tx, userId) : null,
  };
}
