import type { Order, SetOrderStatusInput } from '@solecheck/contracts';

export const STEP_LABELS: Readonly<Record<SetOrderStatusInput['status'], string>> = {
  shipped: 'Označit jako odeslané',
  delivered: 'Označit jako doručené',
};

/** The step an admin can take instead of the seller or the buyer; null at the end and for an unpaid order. */
export function nextStatus({ status, paymentStatus }: Order): SetOrderStatusInput['status'] | null {
  if (paymentStatus !== 'paid') return null;
  if (status === 'new') return 'shipped';
  return status === 'shipped' ? 'delivered' : null;
}
