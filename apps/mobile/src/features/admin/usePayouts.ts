import type { AdminPayout, DecidePayoutInput, PayoutStatus } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { decidePayout, fetchAnyPayout, fetchBankDetails, fetchPayouts } from '../../api/admin';
import { errorNotice } from '../../api/error-notice';
import { useSession } from '../../auth/session';
import { useToast } from '../../ui/Toast';
import { visitorKey } from '../listing-detail/useListing';
import { useStep } from '../steps/useStep';
import { walletChanged } from '../wallet/cache';

const PAYOUTS = 'admin-payouts';
const PAYOUT = 'admin-payout';
const ALREADY_DECIDED = 'Tuto výplatu už vyřídil jiný administrátor.';

const payoutKey = (id: string, visitor: string) => [PAYOUT, visitor, id] as const;

/** What waits from the longest waiting, what is done from the newest. */
export function usePayouts(status: PayoutStatus) {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [PAYOUTS, visitorKey(state), status],
    queryFn: ({ pageParam }) => withToken((token) => fetchPayouts(token, status, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  return { query, payouts: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

export function usePayout(id: string) {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: payoutKey(id, visitorKey(state)),
    queryFn: () => withToken((token) => fetchAnyPayout(token, id)),
  });
}

/** Approves, rejects or pays; each of them once (see `useStep`). */
export function usePayoutDecision(id: string) {
  const { state } = useSession();
  const client = useQueryClient();
  const { busy, run } = useStep<AdminPayout>({
    onDone: (payout) => {
      client.setQueryData(payoutKey(id, visitorKey(state)), payout);
    },
    refresh: () => {
      for (const key of [PAYOUTS, PAYOUT, 'badges']) void client.invalidateQueries({ queryKey: [key] });
      // An admin sells as well.
      walletChanged(client);
    },
    changed: { invalid_state: ALREADY_DECIDED, not_found: ALREADY_DECIDED },
  });
  return {
    busy,
    decide: (decision: DecidePayoutInput) =>
      run({ request: decision, send: (token, key) => decidePayout(token, id, key, decision) }),
  };
}

/**
 * The whole account number, for as long as its screen is open in front of the
 * administrator and only in the state of that screen: it is not a query, so
 * nothing keeps a copy of it. `inactive` counts as leaving, too: that is when
 * iOS takes the picture for the app switcher.
 */
export function useBankDetails(id: string) {
  const { withToken } = useSession();
  const toast = useToast();
  const [iban, setIban] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Of the last look at the screen: an answer to an older one comes too late. */
  const visit = useRef(0);

  useFocusEffect(
    useCallback(() => {
      const forget = () => {
        visit.current += 1;
        setIban(null);
        setBusy(false);
      };
      const subscription = AppState.addEventListener('change', (state) => {
        if (state !== 'active') forget();
      });
      return () => {
        subscription.remove();
        forget();
      };
    }, []),
  );

  async function reveal(): Promise<void> {
    if (busy) return;
    const started = visit.current;
    setBusy(true);
    try {
      const details = await withToken((token) => fetchBankDetails(token, id));
      if (visit.current === started) setIban(details.iban);
    } catch (error) {
      if (visit.current === started) toast(errorNotice(error).text);
    } finally {
      if (visit.current === started) setBusy(false);
    }
  }

  return { iban, busy, reveal };
}
