import { CART_MAX } from '@solecheck/domain';
import { z } from 'zod';
import { Email, PersonName, Phone } from './auth.ts';
import { PaymentIntentStatus, ShippingMethod, Uuid } from './common.ts';
import { ListingCard, PublicUser } from './listings.ts';
import { Order } from './orders.ts';
import { boolParam } from './query.ts';

const Czk = z.number().int();

/** The pairs of one checkout; every pair is a single piece, so none may repeat. */
const ListingIds = z
  .array(Uuid)
  .min(1)
  .max(CART_MAX)
  .refine((ids) => new Set(ids).size === ids.length, { error: 'a pair may be there only once' });

/** `POST /checkout/quote` (operationId `quoteCheckout`): the cart lives on the device, guests have one too. */
export const QuoteInput = z.strictObject({ listingIds: ListingIds });
export type QuoteInput = z.infer<typeof QuoteInput>;

export const UnavailableReason = z.enum(['sold', 'reserved', 'not_active', 'own_listing', 'not_found']);
export type UnavailableReason = z.infer<typeof UnavailableReason>;

/** api.yaml `CheckoutQuote`: one future order for each seller; what cannot be bought is not counted. */
export const CheckoutQuote = z.object({
  groups: z.array(
    z.object({
      seller: PublicUser,
      listings: z.array(ListingCard),
      itemsCzk: Czk,
      shippingCzk: Czk,
      totalCzk: Czk,
    }),
  ),
  unavailable: z.array(z.object({ listingId: Uuid, reason: UnavailableReason })),
  itemsCzk: Czk,
  shippingCzk: Czk,
  totalCzk: Czk,
});
export type CheckoutQuote = z.infer<typeof CheckoutQuote>;

/** One line for a parcel label: no line breaks or other control characters. */
const printable = (text: string) => !/\p{Cc}/u.test(text);
const NOT_PRINTABLE = { error: 'must not contain control characters' };

/** One carrier and one pick-up point for the whole purchase; it goes into every order (D2-4, D2-5). */
export const ShippingSelection = z.strictObject({
  method: ShippingMethod,
  /** From the carrier's widget; null when the point was typed in. */
  pointId: z.string().trim().min(1).max(64).refine(printable, NOT_PRINTABLE).nullable().default(null),
  pointLabel: z.string().trim().min(5).max(300).refine(printable, NOT_PRINTABLE),
});
export type ShippingSelection = z.infer<typeof ShippingSelection>;

/** Who picks the parcel up. */
export const Recipient = z.strictObject({
  name: PersonName.refine(printable, NOT_PRINTABLE),
  phone: Phone,
  email: Email,
});
export type Recipient = z.infer<typeof Recipient>;

/** `POST /checkout` (operationId `createCheckout`). */
export const CheckoutInput = z.strictObject({
  listingIds: ListingIds,
  shipping: ShippingSelection,
  recipient: Recipient,
  /** What the buyer has agreed to pay; never what is charged, only a reason to stop. */
  expectedTotalCzk: Czk.optional(),
});
export type CheckoutInput = z.infer<typeof CheckoutInput>;

/** api.yaml `Payment`: one for all orders of a checkout; follows the PaymentIntent of Stripe. */
export const Payment = z.object({
  id: Uuid,
  amountCzk: Czk,
  status: PaymentIntentStatus,
  /** Until when the pairs are reserved. */
  expiresAt: z.iso.datetime(),
  orderIds: z.array(Uuid),
  createdAt: z.iso.datetime(),
});
export type Payment = z.infer<typeof Payment>;

/** `GET /payments/{id}`: `verify` asks Stripe even about a payment that has just begun. */
export const GetPaymentQuery = z.strictObject({ verify: boolParam.default(false) });
export type GetPaymentQuery = z.infer<typeof GetPaymentQuery>;

export const CheckoutSession = z.object({
  payment: Payment,
  orders: z.array(Order),
  stripe: z.object({
    /** Never logged and never kept: whoever has it can see and pay this payment. */
    paymentIntentClientSecret: z.string(),
    merchantDisplayName: z.literal('SoleCheck'),
  }),
});
export type CheckoutSession = z.infer<typeof CheckoutSession>;

/**
 * `details` of 409 `listing_unavailable` from `POST /checkout`. `paymentId`:
 * the buyer's own earlier payment has these pairs and is paid or being
 * processed, so the app shows its result (K5) instead of a second payment.
 */
export const CheckoutConflict = z.looseObject({
  listingIds: z.array(Uuid),
  quote: CheckoutQuote.optional(),
  paymentId: Uuid.optional(),
});
export type CheckoutConflict = z.infer<typeof CheckoutConflict>;
