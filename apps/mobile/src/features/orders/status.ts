import type { CancelReason, Order } from '@solecheck/contracts';
import { formatDay, formatTime } from '@solecheck/domain';
import type { BadgeTone } from '../../ui/Badge';
import { CircleCheckIcon, PackageIcon, TruckIcon, UndoIcon, XIcon, type LucideIcon } from '../../ui/icons';
import type { TimelineStep } from '../../ui/StatusTimeline';

export type StatusLook = { label: string; icon: LucideIcon; tone: BadgeTone };

/** design.md § 11.3. */
export function orderStatus({ status, paymentStatus, myRole }: Order): StatusLook {
  switch (status) {
    case 'new':
      if (paymentStatus === 'pending') return { label: 'Platba nedokončena', icon: XIcon, tone: 'neutral' };
      return myRole === 'seller'
        ? { label: 'K odeslání', icon: PackageIcon, tone: 'warning' }
        : { label: 'Zaplaceno', icon: CircleCheckIcon, tone: 'success' };
    case 'shipped':
      return { label: 'Odesláno', icon: TruckIcon, tone: 'info' };
    case 'delivered':
      return { label: 'Doručeno', icon: CircleCheckIcon, tone: 'success' };
    case 'cancelled':
      return paymentStatus === 'refunded'
        ? { label: 'Zrušeno, peníze vráceny', icon: UndoIcon, tone: 'neutral' }
        : { label: 'Platba nedokončena', icon: XIcon, tone: 'neutral' };
  }
}

const CANCEL_REASONS: Readonly<Record<CancelReason, string>> = {
  admin: 'Zrušeno administrátorem',
  listing_unavailable: 'Pár mezitím koupil někdo jiný',
  payment_expired: 'Rezervace vypršela',
  payment_failed: 'Platba se nezdařila',
  buyer_cancelled: 'Platba zrušena',
};

/** «12. 3. 14:20», for a step that has been taken. */
export function momentOf(at: string | null | undefined, now: Date): string | undefined {
  if (!at) return undefined;
  const date = new Date(at);
  return `${formatDay(date, now)} ${formatTime(date)}`;
}

function cancelledSteps(order: Order, now: Date): TimelineStep[] {
  const { cancelReason, cancelNote, cancelledAt, refundedAt, myRole } = order;
  const why = [cancelReason ? CANCEL_REASONS[cancelReason] : null, cancelNote].filter(Boolean).join(': ');
  const steps: TimelineStep[] = [
    {
      label: 'Zrušeno',
      detail: [momentOf(cancelledAt, now), why].filter(Boolean).join('\n'),
      state: 'cancelled',
    },
  ];
  if (refundedAt) {
    // The bank of the buyer takes its time after us.
    const toCard = myRole === 'buyer' ? 'Peníze vrátíme na kartu' : null;
    steps.push({
      label: 'Peníze vráceny',
      detail: [momentOf(refundedAt, now), toCard].filter(Boolean).join('\n'),
      state: 'done',
    });
  }
  return steps;
}

/** Zaplaceno → Odesláno → Doručeno, or how it has ended instead (design.md § 6.6 U3). */
export function orderSteps(order: Order, now: Date): TimelineStep[] {
  const { status, paidAt, shippedAt, deliveredAt, deliveredBy } = order;
  const taken = [paidAt, shippedAt, deliveredAt].filter(Boolean).length;
  const labels = [
    'Zaplaceno',
    'Odesláno',
    deliveredBy === 'auto' ? 'Doručeno (potvrzeno automaticky)' : 'Doručeno',
  ];
  const stateOf = (index: number): TimelineStep['state'] => {
    if (index >= taken) return 'future';
    const isLast = index === taken - 1;
    return isLast && (status === 'new' || status === 'shipped') ? 'current' : 'done';
  };
  const steps = [paidAt, shippedAt, deliveredAt].map((at, index) => ({
    label: labels[index] ?? '',
    detail: momentOf(at, now),
    state: stateOf(index),
  }));
  return status === 'cancelled' ? [...steps.slice(0, taken), ...cancelledSteps(order, now)] : steps;
}
