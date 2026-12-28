import type { BankAccountInput, PayoutDetails, RequestPayoutInput, Payout } from '@solecheck/contracts';
import { formatCzk } from '@solecheck/domain';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchMovements,
  fetchMyPayouts,
  fetchPayoutDetails,
  fetchWallet,
  requestPayout,
  savePayoutDetails,
} from '../../api/wallet';
import { useSession } from '../../auth/session';
import { visitorKey } from '../listing-detail/useListing';
import { useStep } from '../steps/useStep';
import { WALLET, walletChanged } from './cache';

const detailsKey = (visitor: string) => [WALLET, visitor, 'details'] as const;

export function useWallet() {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: [WALLET, visitorKey(state), 'balance'],
    queryFn: () => withToken(fetchWallet),
    // Before somebody decides about money, what is shown of it has to be true.
    refetchOnMount: 'always',
    enabled: state.status === 'signedIn',
  });
}

/** The saved account as it may be shown; null when there is none. */
export function usePayoutDetails() {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: detailsKey(visitorKey(state)),
    queryFn: () => withToken(fetchPayoutDetails),
    refetchOnMount: 'always',
    enabled: state.status === 'signedIn',
  });
}

export function useMyPayouts() {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [WALLET, visitorKey(state), 'payouts'],
    queryFn: ({ pageParam }) => withToken((token) => fetchMyPayouts(token, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: state.status === 'signedIn',
  });
  return { query, payouts: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

export function useMovements() {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [WALLET, visitorKey(state), 'movements'],
    queryFn: ({ pageParam }) => withToken((token) => fetchMovements(token, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: state.status === 'signedIn',
  });
  return { query, movements: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

export const INVALID_ACCOUNT = 'Neplatné číslo účtu. Zkontrolujte ho.';
export const TOO_MUCH = 'Částka je vyšší než zůstatek';
export const belowMinimum = (minCzk: number) => `Minimální výplata je ${formatCzk(minCzk)}`;

/** Saves the account for next time. The number goes to the server and stays nowhere here. */
export function useSaveDetails() {
  const { state } = useSession();
  const client = useQueryClient();
  const { busy, run } = useStep<PayoutDetails>({
    onDone: (details) => {
      client.setQueryData(detailsKey(visitorKey(state)), details);
    },
    refresh: () => {
      walletChanged(client);
    },
    failed: { invalid_iban: INVALID_ACCOUNT },
  });
  return {
    busy,
    save: (account: BankAccountInput) =>
      run({ request: account, send: (token) => savePayoutDetails(token, account) }),
  };
}

/** Asks for a payout, once (see `useStep`). */
export function useRequestPayout(minCzk: number) {
  const client = useQueryClient();
  const { busy, run } = useStep<Payout>({
    onDone: () => undefined,
    refresh: () => {
      walletChanged(client);
    },
    changed: { payout_open: 'Už máte jednu žádost v řízení' },
    failed: {
      invalid_iban: INVALID_ACCOUNT,
      below_minimum: belowMinimum(minCzk),
      insufficient_funds: TOO_MUCH,
    },
    unsettled: ['insufficient_funds', 'payout_details_missing'],
  });
  return {
    busy,
    ask: (input: RequestPayoutInput) =>
      run({ request: input, send: (token, key) => requestPayout(token, key, input) }),
  };
}
