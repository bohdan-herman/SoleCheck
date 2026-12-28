import type { Payout, PayoutStatus } from '@solecheck/contracts';
import { formatCzk } from '@solecheck/domain';
import { CircleCheckIcon, ClockIcon, XIcon } from '../../ui/icons';
import type { StatusLook } from '../orders/status';

/** design.md § 11.3. */
export const PAYOUT_STATUS: Readonly<Record<PayoutStatus, StatusLook>> = {
  requested: { label: 'Čeká na schválení', icon: ClockIcon, tone: 'warning' },
  approved: { label: 'Schváleno, odesíláme', icon: ClockIcon, tone: 'info' },
  paid: { label: 'Vyplaceno', icon: CircleCheckIcon, tone: 'success' },
  rejected: { label: 'Zamítnuto', icon: XIcon, tone: 'danger' },
};

/** «•••• 1234»: all that is shown of an account. */
export const masked = (ibanLast4: string) => `•••• ${ibanLast4}`;

/** «2 000 Kč · •••• 1234». */
export const payoutTitle = ({ amountCzk, ibanLast4 }: Payout) =>
  `${formatCzk(amountCzk)} · ${masked(ibanLast4)}`;
