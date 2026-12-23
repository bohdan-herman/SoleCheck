import type { PaymentIntentStatus } from '@solecheck/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { fetchPayment } from '../../api/checkout';
import { useSession } from '../../auth/session';
import { visitorKey } from '../listing-detail/useListing';

/** Also asked for again when `order.updated` comes (realtime/events.ts). */
export const PAYMENT = 'payment';

const POLL_MS = 2_000;
const PATIENCE_MS = 30_000;

const isPending = (status: PaymentIntentStatus | undefined) =>
  status === undefined || status === 'requires_payment' || status === 'processing';

/** `GET /payments/{id}` until it is decided, at most for 30 s; after that `isLate`, and news still get through. */
export function usePaymentStatus(paymentId: string) {
  const session = useSession();
  const [isLate, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setLate(true);
    }, PATIENCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  const { data, error, refetch } = useQuery({
    queryKey: [PAYMENT, visitorKey(session.state), paymentId],
    queryFn: () => session.withToken((token) => fetchPayment(token, paymentId)),
    enabled: session.state.status === 'signedIn',
    staleTime: 0,
    refetchInterval: ({ state }) => (isLate || !isPending(state.data?.status) ? false : POLL_MS),
  });
  return { status: isPending(data?.status) ? null : (data?.status ?? null), error, refetch, isLate };
}
