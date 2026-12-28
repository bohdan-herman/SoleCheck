import { z } from 'zod';
import { Phone } from './auth.ts';
import {
  Cursor,
  cursorPage,
  Limit,
  OrderStatus,
  PaymentStatus,
  ShippingMethod,
  SizeEu,
  Uuid,
} from './common.ts';
import { PublicUser } from './listings.ts';
import { freeText, listParam } from './query.ts';

const Moment = z.iso.datetime();
const Czk = z.number().int();

export const CancelReason = z.enum([
  'payment_expired',
  'payment_failed',
  'buyer_cancelled',
  'admin',
  'listing_unavailable',
]);
export type CancelReason = z.infer<typeof CancelReason>;

/** One seller's part of a purchase (api.yaml `Order`), for the buyer, the seller of a paid order and an admin. */
export const Order = z.object({
  id: Uuid,
  number: z.number().int(),
  displayNumber: z.string().regex(/^SC-\d{5,}$/),
  buyer: PublicUser,
  seller: PublicUser,
  items: z.array(
    z.object({
      id: Uuid,
      listingId: Uuid,
      /** The buyer's conversation about this pair, if there is one; never in an admin's answer. */
      conversationId: Uuid.nullable(),
      priceCzk: Czk,
      title: z.string(),
      sizeEu: SizeEu,
      thumbUrl: z.url().nullable(),
    }),
  ),
  itemsCzk: Czk,
  shippingCzk: Czk,
  feeCzk: Czk,
  totalCzk: Czk,
  shippingMethod: ShippingMethod,
  shippingAddress: z.string(),
  shippingPointId: z.string().nullable(),
  recipient: z.object({ name: z.string(), phone: Phone, email: z.string() }),
  trackingNumber: z.string().nullable(),
  paymentStatus: PaymentStatus,
  status: OrderStatus,
  cancelReason: CancelReason.nullable().optional(),
  /** Why an admin has cancelled the order. */
  cancelNote: z.string().nullable().optional(),
  deliveredBy: z.enum(['buyer', 'auto', 'admin']).nullable().optional(),
  refundedAt: Moment.nullable().optional(),
  myRole: z.enum(['buyer', 'seller', 'admin']),
  paidAt: Moment.nullable().optional(),
  shippedAt: Moment.nullable().optional(),
  deliveredAt: Moment.nullable().optional(),
  /** When it will count as delivered if the buyer says nothing; only while it is on its way. */
  autoDeliveryAt: Moment.nullable().optional(),
  /** Only for the seller, once the order is delivered. */
  fundsReleaseAt: Moment.nullable().optional(),
  cancelledAt: Moment.nullable().optional(),
  createdAt: Moment,
});
export type Order = z.infer<typeof Order>;

const Statuses = listParam(OrderStatus, OrderStatus.options.length).optional();

/** `GET /orders`, parsed from the URL: the caller's purchases or sales, only those that have been paid. */
export const ListOrdersQuery = z.object({
  role: z.enum(['buyer', 'seller']),
  status: Statuses,
  cursor: Cursor.optional(),
  limit: Limit,
});
export type ListOrdersQuery = z.output<typeof ListOrdersQuery>;

/** `GET /admin/orders`, parsed from the URL. */
export const AdminOrdersQuery = z.object({
  status: Statuses,
  paymentStatus: PaymentStatus.optional(),
  cursor: Cursor.optional(),
  limit: Limit,
});
export type AdminOrdersQuery = z.output<typeof AdminOrdersQuery>;

export const OrdersPage = cursorPage(Order);
export type OrdersPage = z.infer<typeof OrdersPage>;

export const TRACKING_NUMBER_MAX = 64;
/** Letters without diacritics, digits, spaces and hyphens. */
export const TRACKING_NUMBER = /^[A-Za-z0-9 -]+$/;

/** `POST /orders/{id}/ship`; the number is up to the seller (D2-6), nothing but spaces is none. */
export const ShipOrderInput = z.strictObject({
  trackingNumber: z
    .string()
    .max(TRACKING_NUMBER_MAX)
    .regex(TRACKING_NUMBER)
    .transform((text) => text.trim() || undefined)
    .optional(),
});
export type ShipOrderInput = z.input<typeof ShipOrderInput>;

export const ORDER_NOTE_MAX = 300;
export const CANCEL_REASON_MIN = 3;

/** `POST /admin/orders/{id}/status`. The note is for the audit log. */
export const SetOrderStatusInput = z.strictObject({
  status: OrderStatus.extract(['shipped', 'delivered']),
  note: freeText(ORDER_NOTE_MAX).optional(),
});
export type SetOrderStatusInput = z.input<typeof SetOrderStatusInput>;

/** `POST /admin/orders/{id}/cancel`: both sides of the order can read the reason. */
export const CancelOrderInput = z.strictObject({
  reason: freeText(ORDER_NOTE_MAX).pipe(z.string().min(CANCEL_REASON_MIN)),
  relistListing: z.boolean().default(true),
});
export type CancelOrderInput = z.input<typeof CancelOrderInput>;
