import type { Payout, PayoutDetails, Wallet, WalletTransaction } from '@solecheck/contracts';
import { apiError, json, ME, type FetchMock } from './api';
import { BADGES, march, orderId, type Step } from './orders';
import { payoutId } from './payouts';

export const movementId = (n: number) => `0193f0a0-0000-7000-8030-${String(n).padStart(12, '0')}`;

export const WALLET: Wallet = {
  pendingCzk: 5890,
  availableCzk: 12_480,
  payoutReservedCzk: 0,
  payoutMinCzk: 200,
  hasPayoutDetails: true,
};
export const DETAILS: PayoutDetails = {
  ibanLast4: '5399',
  accountHolder: 'Jana Nováková',
  updatedAt: march(1),
};

export function payout(n: number, overrides: Partial<Payout> = {}): Payout {
  return {
    id: payoutId(n),
    amountCzk: 2000,
    status: 'requested',
    ibanLast4: '5399',
    bankReference: null,
    rejectReason: null,
    createdAt: march(12),
    decidedAt: null,
    paidAt: null,
    ...overrides,
  };
}

export function movement(n: number, overrides: Partial<WalletTransaction> = {}): WalletTransaction {
  return {
    id: movementId(n),
    kind: 'sale_released',
    title: 'Prodej · Nike Dunk Low',
    payoutStatus: null,
    account: 'available',
    amountCzk: 5990,
    orderId: orderId(n),
    payoutId: null,
    memo: null,
    createdAt: march(12),
    ...overrides,
  };
}

type State = {
  wallet: Wallet;
  details: PayoutDetails | null;
  payouts: Payout[];
  movements: WalletTransaction[];
};

/** The wallet of Jana in memory, as the API gives it; `answer` replaces the next answer to a change. */
export function walletServer(fetchMock: FetchMock, state: Partial<State> = {}) {
  const server = {
    wallet: WALLET,
    details: DETAILS as PayoutDetails | null,
    payouts: [] as Payout[],
    movements: [] as WalletTransaction[],
    answer: null as (() => Response | Promise<Response>) | null,
    isDown: false,
    ...state,
  };
  const steps: Step[] = [];
  const page = (items: unknown[]) => json(200, { items, nextCursor: null });

  function askForPayout({ amountCzk }: { amountCzk: number }): Response {
    const made = payout(9, { amountCzk });
    const { wallet } = server;
    server.payouts = [made, ...server.payouts];
    server.wallet = {
      ...wallet,
      availableCzk: wallet.availableCzk - amountCzk,
      payoutReservedCzk: amountCzk,
    };
    return json(201, made);
  }

  function save({ iban, accountHolder }: { iban: string; accountHolder: string }): Response {
    server.details = { ibanLast4: iban.slice(-4), accountHolder, updatedAt: march(12) };
    return json(200, server.details);
  }

  const respond = (input: unknown, init?: RequestInit): Response | Promise<Response> => {
    const path = new URL(input as string).pathname.replace('/api/v1', '');
    if (path === '/me') return json(200, ME);
    if (path === '/me/badges') return json(200, BADGES);
    if (server.isDown) return Promise.reject(new TypeError('offline'));
    if (path.startsWith('/wallet') && (init?.method === 'POST' || init?.method === 'PUT')) {
      const body: unknown = JSON.parse(init.body as string);
      steps.push({ path, body, key: (init.headers as Record<string, string>)['idempotency-key'] });
      const { answer } = server;
      server.answer = null;
      if (answer) return answer();
      return path === '/wallet/payouts'
        ? askForPayout(body as { amountCzk: number })
        : save(body as { iban: string; accountHolder: string });
    }
    switch (path) {
      case '/wallet':
        return json(200, server.wallet);
      case '/wallet/transactions':
        return page(server.movements);
      case '/wallet/payouts':
        return page(server.payouts);
      case '/wallet/payout-details':
        return server.details ? json(200, server.details) : apiError(404, 'not_found');
      default:
        return apiError(404, 'not_found');
    }
  };
  fetchMock.mockImplementation((input, init) => Promise.resolve(respond(input, init)));
  return { server, steps };
}
