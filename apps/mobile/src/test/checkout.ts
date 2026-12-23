import type { CheckoutQuote, CheckoutSession, Order, Payment, PublicConfig } from '@solecheck/contracts';
import { pairTitle } from '@solecheck/domain';
import { useCheckout } from '../state/checkout';
import { ME } from './api';

const id = (n: number) => `0193f0a0-0000-7000-8009-${String(n).padStart(12, '0')}`;
export const PAYMENT_ID = id(1);
export const POINT = { pointId: '12345', pointLabel: 'Z-BOX Praha 6, Evropská 120' };
export const RECIPIENT = { name: 'Jana Nováková', phone: '+420777123456', email: 'jana@example.test' };
const MINUTES = 60_000;

export const PUBLIC_CONFIG: PublicConfig = {
  shippingFeeCzk: 100,
  reservationMinutes: 20,
  payoutMinCzk: 200,
  autoDeliveryDays: 14,
  aiReviewThresholdPct: 90,
  shippingMethods: ['zasilkovna', 'ppl', 'balikovna'],
  termsVersion: 'draft-1',
  stripePublishableKeyHint: 'pk_test',
};

export function paymentOf(overrides: Partial<Payment> = {}): Payment {
  const now = Date.now();
  return {
    id: PAYMENT_ID,
    amountCzk: 7340,
    status: 'requires_payment',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 20 * MINUTES).toISOString(),
    orderIds: [],
    ...overrides,
  };
}

/** What `POST /checkout` answers when everything in the quote gets reserved. */
export function sessionOf(quote: CheckoutQuote, payment: Partial<Payment> = {}): CheckoutSession {
  const made = paymentOf({ amountCzk: quote.totalCzk, ...payment });
  const orders = quote.groups.map(({ seller, listings, ...sums }, n): Order => ({
    id: id(100 + n),
    number: 10_234 + n,
    displayNumber: `SC-${10_234 + n}`,
    buyer: { id: ME.id, name: ME.name, memberSinceYear: 2026 },
    seller,
    items: listings.map((listing) => ({
      id: listing.id,
      listingId: listing.id,
      conversationId: null,
      priceCzk: listing.priceCzk ?? 0,
      title: pairTitle(listing.product),
      sizeEu: 43,
      thumbUrl: null,
    })),
    ...sums,
    feeCzk: 0,
    shippingMethod: 'zasilkovna',
    shippingAddress: POINT.pointLabel,
    shippingPointId: POINT.pointId,
    recipient: RECIPIENT,
    trackingNumber: null,
    paymentStatus: 'pending',
    status: 'new',
    cancelReason: null,
    cancelNote: null,
    deliveredBy: null,
    refundedAt: null,
    myRole: 'buyer',
    paidAt: null,
    shippedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    createdAt: made.createdAt,
  }));
  return {
    payment: { ...made, orderIds: orders.map((order) => order.id) },
    orders,
    stripe: { paymentIntentClientSecret: 'pi_1_secret_2', merchantDisplayName: 'SoleCheck' },
  };
}

/** K2 has been filled in. */
export function fillDelivery(): void {
  useCheckout.getState().reset();
  useCheckout.getState().set({ method: 'zasilkovna', point: POINT, recipient: RECIPIENT });
}
