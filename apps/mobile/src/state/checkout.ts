import type { CheckoutSession, Recipient, ShippingMethod, ShippingSelection } from '@solecheck/contracts';
import { create } from 'zustand';

export type PickupPoint = Pick<ShippingSelection, 'pointId' | 'pointLabel'>;

/**
 * One decision to pay and its `Idempotency-Key`. While the server has not
 * answered, the same decision goes out with the same key, so a lost answer
 * cannot reserve the pairs, or charge the card, twice.
 */
export type Attempt = { key: string; request: string; startedAt: number };

/** A payment the pairs are reserved for; `deadline` in the time of this device. */
export type Reservation = { checkout: CheckoutSession; deadline: number };

/** What K5 shows about a payment; the orders are not known when it comes from an earlier attempt. */
export type PaymentResult = {
  paymentId: string;
  orders: { id: string; displayNumber: string; sellerName: string }[];
  listingIds: string[];
};

type CheckoutData = {
  method: ShippingMethod | null;
  point: PickupPoint | null;
  recipient: Recipient | null;
  attempt: Attempt | null;
  reservation: Reservation | null;
  result: PaymentResult | null;
};

type CheckoutState = CheckoutData & {
  /** A point belongs to its carrier. */
  setMethod: (method: ShippingMethod) => void;
  set: (data: Partial<CheckoutData>) => void;
  reset: () => void;
};

const NOTHING: CheckoutData = {
  method: null,
  point: null,
  recipient: null,
  attempt: null,
  reservation: null,
  result: null,
};

/**
 * K2–K5 between their screens. In memory only, and forgotten as soon as the
 * checkout closes: it has a name, a phone number, an address and the secret of
 * a payment, none of which may stay on the device.
 */
export const useCheckout = create<CheckoutState>()((set) => ({
  ...NOTHING,
  setMethod: (method) => {
    set((state) => (state.method === method ? {} : { method, point: null }));
  },
  set: (data) => {
    set(data);
  },
  reset: () => {
    set(NOTHING);
  },
}));
