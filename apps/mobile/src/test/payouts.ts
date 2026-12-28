import type { AdminPayout } from '@solecheck/contracts';
import { ADMIN } from './admin';
import { apiError, json, type FetchMock } from './api';
import { BADGES, march, PETR, type Step } from './orders';

export const payoutId = (n: number) => `0193f0a0-0000-7000-8020-${String(n).padStart(12, '0')}`;
/** The example of the IBAN Registry, nobody's real account. */
export const IBAN = 'CZ6508000000192000145399';

/** Petr wants his money. */
export function adminPayout(n: number, overrides: Partial<AdminPayout> = {}): AdminPayout {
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
    user: PETR,
    accountHolder: 'Petr Svoboda st.',
    walletAvailableCzk: 600,
    ...overrides,
  };
}

const AFTER = {
  approve: { status: 'approved', decidedAt: march(13) },
  mark_paid: { status: 'paid', decidedAt: march(13), paidAt: march(13) },
  reject: { status: 'rejected', decidedAt: march(13), walletAvailableCzk: 2600 },
} as const satisfies Record<string, Partial<AdminPayout>>;

/** The payouts in memory, as the API gives them to an admin; `answer` replaces the next answer to a decision. */
export function payoutsServer(fetchMock: FetchMock, payouts: AdminPayout[], me: unknown = ADMIN) {
  const server = {
    payouts,
    answer: null as (() => Response | Promise<Response>) | null,
    /** Replaces the answer with the account number. */
    details: null as (() => Response | Promise<Response>) | null,
  };
  const steps: Step[] = [];
  const reveals: string[] = [];
  const respond = (input: unknown, init?: RequestInit): Response | Promise<Response> => {
    const { pathname, searchParams } = new URL(input as string);
    const path = pathname.replace('/api/v1', '');
    if (path === '/me') return json(200, me);
    if (path === '/me/badges') return json(200, BADGES);
    if (path === '/admin/payouts') {
      const items = server.payouts.filter(({ status }) => status === searchParams.get('status'));
      return json(200, { items, nextCursor: null });
    }
    const [, id, rest] = /^\/admin\/payouts\/([^/]+)(?:\/([a-z-]+))?$/.exec(path) ?? [];
    const found = server.payouts.find((item) => item.id === id);
    if (!found) return apiError(404, 'not_found');
    if (rest === undefined) return json(200, found);
    if (rest === 'bank-details') {
      reveals.push(found.id);
      return server.details?.() ?? json(200, { iban: IBAN, accountHolder: found.accountHolder });
    }
    const body = JSON.parse(init?.body as string) as { action: keyof typeof AFTER } & Record<string, string>;
    steps.push({ path, body, key: (init?.headers as Record<string, string>)['idempotency-key'] });
    const { answer } = server;
    server.answer = null;
    if (answer) return answer();
    const { action, bankReference = null, reason = null } = body;
    const decided = { ...found, ...AFTER[action], bankReference, rejectReason: reason };
    server.payouts = server.payouts.map((item) => (item === found ? decided : item));
    return json(200, decided);
  };
  fetchMock.mockImplementation((input, init) => Promise.resolve(respond(input, init)));
  return { server, steps, reveals };
}
