import type { AdminAiReviewItem, Badges } from '@solecheck/contracts';
import { apiError, json, ME, type FetchMock } from './api';
import { listingDetail } from './listings';
import { aiCheck } from './selling';

export const ADMIN = { ...ME, role: 'admin' };

export function review(
  n: number,
  check: Partial<AdminAiReviewItem['aiCheck']> = {},
  listing: Partial<AdminAiReviewItem['listing']> = {},
): AdminAiReviewItem {
  const detail = listingDetail({ status: 'checking', aiCard: null, publishedAt: null, ...listing });
  const id = `0193f0a0-0000-7000-8000-0000000001a${n}`;
  return {
    aiCheck: {
      ...aiCheck({ id, status: 'needs_review' }),
      authenticityPct: 84.25,
      conditionScore: 7,
      verdict: 'suspicious',
      reviewReason: 'low_authenticity',
      labelSkuRead: 'DZ5485 612',
      durationMs: 3400,
      completedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      ...check,
    },
    listing: detail,
    seller: detail.seller,
    sellerStats: { listings: 5, rejected: 1 },
  };
}

export const QUEUES = { aiReviews: 4, reports: 2, payouts: 0, products: 1052, ledgerMismatches: 0 };

export const badgesOf = (adminQueues: Badges['adminQueues']): Badges => ({
  unreadConversations: 0,
  salesToShip: 0,
  ordersInTransit: 0,
  activeListings: 0,
  pendingAiChecks: 0,
  adminQueues,
});

export type Decision = { id: string; body: unknown; key: string | undefined };

/** The admin's side of the API with its queue in memory; `answer` replaces the next decision's answer. */
export function adminServer(fetchMock: FetchMock, queue: AdminAiReviewItem[], me: unknown = ADMIN) {
  const server = {
    queue,
    answer: null as (() => Response | Promise<Response>) | null,
    badges: (): Response | Promise<Response> => json(200, badgesOf(QUEUES)),
  };
  const decisions: Decision[] = [];
  fetchMock.mockImplementation((input, init) => {
    const path = new URL(input as string).pathname.replace('/api/v1', '');
    if (path === '/me') return Promise.resolve(json(200, me));
    if (path === '/me/badges') return Promise.resolve(server.badges());
    if (path === '/admin/ai-reviews') {
      return Promise.resolve(json(200, { items: server.queue, nextCursor: null }));
    }
    const [, id, decision] = /^\/admin\/ai-reviews\/([^/]+)(\/decision)?$/.exec(path) ?? [];
    const item = queue.find(({ aiCheck: { id: itsId } }) => itsId === id);
    if (id === undefined || !item) return Promise.resolve(apiError(404, 'not_found'));
    if (decision === undefined) return Promise.resolve(json(200, item));
    const headers = init?.headers as Record<string, string>;
    decisions.push({ id, body: JSON.parse(init?.body as string), key: headers['idempotency-key'] });
    const { answer } = server;
    server.answer = null;
    if (answer) return Promise.resolve(answer());
    server.queue = server.queue.filter((other) => other !== item);
    return Promise.resolve(json(200, { ...item.aiCheck, status: 'reviewed' }));
  });
  return { server, decisions };
}
