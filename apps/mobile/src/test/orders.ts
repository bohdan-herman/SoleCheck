import type { Order } from '@solecheck/contracts';
import { ME, apiError, json, type FetchMock } from './api';
import { paymentOf } from './checkout';

export const orderId = (n: number) => `0193f0a0-0000-7000-8010-${String(n).padStart(12, '0')}`;
export const PETR = {
  id: '0193f0a0-0000-7000-8000-0000000000b1',
  name: 'Petr Svoboda',
  memberSinceYear: 2026,
};
const JANA = { id: ME.id, name: ME.name, memberSinceYear: 2026 };
const DAY = 86_400_000;
/** Noon of a day in March of this year, as the Czech dates in the tests are written. */
export const march = (day: number) => new Date(new Date().getFullYear(), 2, day, 14, 20).toISOString();

/** A paid order that Jana has made at Petr's. */
export function order(n: number, overrides: Partial<Order> = {}): Order {
  return {
    id: orderId(n),
    number: 10_233 + n,
    displayNumber: `SC-${10_233 + n}`,
    buyer: JANA,
    seller: PETR,
    items: [
      {
        id: orderId(500 + n),
        listingId: orderId(600 + n),
        conversationId: null,
        priceCzk: 5890,
        title: `Air Jordan ${n} Chicago`,
        sizeEu: 43,
        thumbUrl: null,
      },
    ],
    itemsCzk: 5890,
    shippingCzk: 100,
    feeCzk: 0,
    totalCzk: 5990,
    shippingMethod: 'zasilkovna',
    shippingAddress: 'Z-BOX Praha 6, Evropská 120',
    shippingPointId: '12345',
    recipient: { name: 'Jana Nováková', phone: '+420777123456', email: 'jana@example.test' },
    trackingNumber: null,
    paymentStatus: 'paid',
    status: 'new',
    cancelReason: null,
    cancelNote: null,
    deliveredBy: null,
    refundedAt: null,
    myRole: 'buyer',
    paidAt: march(12),
    shippedAt: null,
    deliveredAt: null,
    autoDeliveryAt: null,
    cancelledAt: null,
    createdAt: march(12),
    ...overrides,
  };
}

/** The same order in Jana's hands as the seller's: Petr has bought. */
export const sale = (n: number, overrides: Partial<Order> = {}) =>
  order(n, { myRole: 'seller', buyer: PETR, seller: JANA, fundsReleaseAt: null, ...overrides });

export const SHIPPED = {
  status: 'shipped',
  shippedAt: march(13),
  autoDeliveryAt: march(27),
} as const satisfies Partial<Order>;
export const DELIVERED = {
  status: 'delivered',
  shippedAt: march(13),
  deliveredAt: march(15),
  deliveredBy: 'buyer',
  autoDeliveryAt: null,
} as const satisfies Partial<Order>;
export const REFUNDED = {
  status: 'cancelled',
  paymentStatus: 'refunded',
  cancelReason: 'admin',
  cancelNote: 'Prodejce pár nemá.',
  cancelledAt: march(14),
  refundedAt: march(14),
} as const satisfies Partial<Order>;

export const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

export const BADGES = {
  unreadConversations: 0,
  salesToShip: 2,
  ordersInTransit: 1,
  activeListings: 0,
  pendingAiChecks: 0,
  adminQueues: null,
};

export type Step = { path: string; body: unknown; key: string | undefined };

/** The orders in memory, as the API gives them; `answer` replaces the next answer to a step. */
export function ordersServer(fetchMock: FetchMock, orders: Order[], me: unknown = ME) {
  const server = {
    orders,
    answer: null as (() => Response | Promise<Response>) | null,
    isDown: false,
  };
  const steps: Step[] = [];
  const queries: string[] = [];
  const page = (items: Order[]) => json(200, { items, nextCursor: null });
  const list = (params: URLSearchParams) => {
    queries.push(params.toString());
    const statuses = params.getAll('status');
    return page(
      server.orders.filter(
        ({ status, myRole }) =>
          (statuses.length === 0 || statuses.includes(status)) &&
          (myRole === 'admin' || myRole === params.get('role')),
      ),
    );
  };
  const AFTER: Readonly<Record<string, Partial<Order>>> = {
    ship: SHIPPED,
    'confirm-delivery': DELIVERED,
    cancel: REFUNDED,
  };
  fetchMock.mockImplementation((input, init) => {
    const { pathname, searchParams } = new URL(input as string);
    const path = pathname.replace('/api/v1', '');
    if (path === '/me') return Promise.resolve(json(200, me));
    if (path === '/realtime/ticket') {
      const url = 'wss://api.example.test/api/v1/realtime';
      return Promise.resolve(json(200, { ticket: 'one-time ticket', url, expiresAt: march(12) }));
    }
    if (path.startsWith('/payments/')) return Promise.resolve(json(200, paymentOf({ status: 'succeeded' })));
    if (path === '/me/badges') return Promise.resolve(json(200, BADGES));
    if (server.isDown) return Promise.reject(new TypeError('offline'));
    if (/^(\/admin)?\/orders$/.test(path)) return Promise.resolve(list(searchParams));
    const [, , id, step] = /^(\/admin)?\/orders\/([^/]+)(?:\/([a-z-]+))?$/.exec(path) ?? [];
    const found = server.orders.find((item) => item.id === id);
    if (!found) return Promise.resolve(apiError(404, 'not_found'));
    if (step === undefined) return Promise.resolve(json(200, found));
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    steps.push({ path, body, key: (init?.headers as Record<string, string>)['idempotency-key'] });
    const { answer } = server;
    server.answer = null;
    if (answer) return Promise.resolve(answer());
    const status = (body as { status?: string } | undefined)?.status;
    const change = AFTER[step] ?? (status === 'shipped' ? SHIPPED : DELIVERED);
    const moved = { ...found, ...change };
    server.orders = server.orders.map((item) => (item === found ? moved : item));
    return Promise.resolve(json(200, moved));
  });
  return { server, steps, queries };
}
