import { z } from 'zod';
import { Message } from './chat.ts';
import { AiCheckStatus, ListingStatus, OrderStatus, PaymentStatus, PayoutStatus, Uuid } from './common.ts';
import { Badges } from './me.ts';

/**
 * The WebSocket protocol (architecture.md § 11.3). Events are only hints:
 * whatever was missed while offline is loaded over REST, which stays the
 * source of truth. Messages are sent and marked as read over REST as well.
 */
const IsoDateTime = z.iso.datetime({ offset: true });

/** How often the app pings; the server takes a socket silent for three of these for dead. */
export const HEARTBEAT_SEC = 30;

/** The ticket or the session behind the socket is no longer valid: get a new ticket. */
export const WS_CLOSE_UNAUTHORIZED = 4401;

/** Exactly these characters: the server answers without waking up (`setWebSocketAutoResponse`). */
export const PING_FRAME = '{"type":"ping","data":{}}';
export const PONG_FRAME = '{"type":"pong","data":{}}';

const event = <T extends string, D extends z.ZodType>(type: T, data: D) =>
  z.object({ type: z.literal(type), id: z.string().optional(), data });

export const ServerEvent = z.discriminatedUnion('type', [
  event('hello', z.object({ serverTime: IsoDateTime, heartbeatSec: z.number().int().positive() })),
  event('message.created', Message),
  event(
    'message.read',
    z.object({ conversationId: Uuid, readerId: Uuid, lastMessageId: Uuid, readAt: IsoDateTime }),
  ),
  event('message.hidden', z.object({ conversationId: Uuid, messageId: Uuid })),
  /** To the buyer a listing that has left the shop is always `withdrawn`, as in REST. */
  event('conversation.updated', z.object({ conversationId: Uuid, listingStatus: ListingStatus })),
  event('ai_check.updated', z.object({ listingId: Uuid, aiCheckId: Uuid, status: AiCheckStatus })),
  event('order.updated', z.object({ orderId: Uuid, status: OrderStatus, paymentStatus: PaymentStatus })),
  /** One's own payout; the wallet has changed with it. */
  event('payout.updated', z.object({ payoutId: Uuid, status: PayoutStatus })),
  event('badges', Badges),
  event('pong', z.object({})),
  event('error', z.object({ code: z.string(), message: z.string() })),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;

/** All a client may say. */
export const ClientFrame = z.object({
  type: z.literal('ping'),
  id: z.string().optional(),
  data: z.object({}),
});
export type ClientFrame = z.infer<typeof ClientFrame>;

/** `POST /realtime/ticket`; `deviceId` is a random UUID of the installation, not of the phone. */
export const RealtimeTicketInput = z.strictObject({ deviceId: Uuid });
export type RealtimeTicketInput = z.infer<typeof RealtimeTicketInput>;

export const RealtimeTicket = z.object({ ticket: z.string(), url: z.url(), expiresAt: IsoDateTime });
export type RealtimeTicket = z.infer<typeof RealtimeTicket>;
