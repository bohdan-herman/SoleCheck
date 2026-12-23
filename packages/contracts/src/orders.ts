import { z } from 'zod';
import { Phone } from './auth.ts';
import { OrderStatus, PaymentStatus, ShippingMethod, SizeEu, Uuid } from './common.ts';
import { PublicUser } from './listings.ts';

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
  autoDeliveryAt: Moment.nullable().optional(),
  /** Only for the seller. */
  fundsReleaseAt: Moment.nullable().optional(),
  cancelledAt: Moment.nullable().optional(),
  createdAt: Moment,
});
export type Order = z.infer<typeof Order>;
