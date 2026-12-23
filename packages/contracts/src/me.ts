import { z } from 'zod';

const Count = z.number().int().nonnegative();

/** `GET /me/badges` and the `badges` event: numbers next to tabs and account rows (design.md § 3.2). */
export const Badges = z.object({
  /** Conversations with at least one unread message, not messages. */
  unreadConversations: Count,
  salesToShip: Count,
  ordersInTransit: Count,
  activeListings: Count,
  pendingAiChecks: Count,
  /** Only for administrators. */
  adminQueues: z
    .object({
      aiReviews: Count,
      reports: Count,
      payouts: Count,
      products: Count,
      ledgerMismatches: Count.optional(),
    })
    .nullable()
    .optional(),
});
export type Badges = z.infer<typeof Badges>;
