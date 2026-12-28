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

export const DevicePlatform = z.enum(['android', 'ios']);
export type DevicePlatform = z.infer<typeof DevicePlatform>;

export const PushToken = z
  .string()
  .max(255)
  .regex(/^Expo(nent)?PushToken\[.+\]$/);

/** `POST /me/push-tokens`; again at every start, so the server knows which devices are still in use. */
export const PushTokenInput = z.strictObject({ token: PushToken, platform: DevicePlatform });
export type PushTokenInput = z.infer<typeof PushTokenInput>;

/**
 * What a notification carries besides its text: ids, from which the app builds
 * the screen to open (design.md § 3.4). A payout opens the wallet.
 */
export const PushData = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message.created'), conversationId: z.uuid() }),
  z.object({ type: z.literal('ai_check.updated'), listingId: z.uuid() }),
  z.object({
    type: z.literal('order.updated'),
    orderId: z.uuid(),
    /** Which side of the order the recipient is: a sale and a purchase have different screens. */
    role: z.enum(['buyer', 'seller']),
  }),
  z.object({ type: z.literal('payout.updated') }),
]);
export type PushData = z.infer<typeof PushData>;
