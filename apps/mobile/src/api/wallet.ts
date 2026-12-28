import {
  Payout,
  PayoutDetails,
  PayoutsPage,
  Wallet,
  WalletTransactionsPage,
  type BankAccountInput,
  type RequestPayoutInput,
} from '@solecheck/contracts';
import { ApiError, requestJson } from './client';

/** The wallet of docs/api.yaml: always of whoever is signed in. */
export function fetchWallet(token: string): Promise<Wallet> {
  return requestJson('/wallet', Wallet, { token });
}

const pageQuery = (cursor: string | null) =>
  cursor === null ? '' : `?${new URLSearchParams({ cursor }).toString()}`;

export function fetchMovements(token: string, cursor: string | null): Promise<WalletTransactionsPage> {
  return requestJson(`/wallet/transactions${pageQuery(cursor)}`, WalletTransactionsPage, { token });
}

export function fetchMyPayouts(token: string, cursor: string | null): Promise<PayoutsPage> {
  return requestJson(`/wallet/payouts${pageQuery(cursor)}`, PayoutsPage, { token });
}

/** The end of the saved account and its holder; null until one has been saved. */
export async function fetchPayoutDetails(token: string): Promise<PayoutDetails | null> {
  try {
    return await requestJson('/wallet/payout-details', PayoutDetails, { token });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function savePayoutDetails(token: string, body: BankAccountInput): Promise<PayoutDetails> {
  return requestJson('/wallet/payout-details', PayoutDetails, { method: 'PUT', token, body });
}

/** `key` stays the same when the same request is sent again. */
export function requestPayout(token: string, key: string, body: RequestPayoutInput): Promise<Payout> {
  return requestJson('/wallet/payouts', Payout, {
    method: 'POST',
    token,
    body,
    headers: { 'idempotency-key': key },
  });
}
