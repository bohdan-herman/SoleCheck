import { CART_MAX } from '@solecheck/domain';
import { z } from 'zod';
import { Uuid } from './common.ts';
import { ListingCard, PublicUser } from './listings.ts';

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
