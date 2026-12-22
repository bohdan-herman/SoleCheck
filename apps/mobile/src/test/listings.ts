import type { ListingCard, ListingPage } from '@solecheck/contracts';

const id = (kind: number, n: number) =>
  `0193f0a0-0000-7000-8${String(kind).padStart(3, '0')}-${String(n).padStart(12, '0')}`;

export function listingCard(n: number, overrides: Partial<ListingCard> = {}): ListingCard {
  return {
    id: id(1, n),
    product: { id: id(2, n), brand: 'Jordan', model: 'Air Jordan 1 High', colorway: 'Chicago' },
    sizeEu: 43,
    condition: 'used',
    priceCzk: 5890,
    status: 'active',
    isReserved: false,
    thumbUrl: `https://api.example.test/api/v1/media/thumb-${n}.webp`,
    aiConditionScore: 9,
    aiAuthenticityPct: 97.4,
    publishedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

export function listingPage(
  cards: readonly ListingCard[],
  page: Partial<Pick<ListingPage, 'nextCursor' | 'total'>> = {},
): ListingPage {
  return { items: [...cards], nextCursor: null, total: cards.length, ...page };
}
