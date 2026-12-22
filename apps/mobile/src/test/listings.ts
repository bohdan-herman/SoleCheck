import type { AiCardPublic, ListingCard, ListingDetail, ListingPage } from '@solecheck/contracts';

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

const SELLER = { id: id(3, 1), name: 'Petr Svoboda', memberSinceYear: 2026 };
const ANGLES = ['side', 'toe', 'heel', 'sole', 'label', 'box'] as const;

export const AI_CARD: AiCardPublic = {
  aiCheckId: id(4, 1),
  authenticityPct: 97.9,
  conditionScore: 9,
  verdict: 'ok',
  defects: [{ code: 'toe_crease', labelCs: 'Zvrásnění špičky', angle: 'toe', severity: 'minor' }],
  summaryCs: 'Pár odpovídá modelu.',
  reviewedByHuman: false,
  modelVersion: 'gemini-test',
  checkedAt: '2025-03-12T10:00:00.000Z',
};

export function listingDetail(overrides: Partial<ListingDetail> = {}): ListingDetail {
  return {
    id: id(1, 1),
    product: {
      id: id(2, 1),
      brand: 'Jordan',
      model: 'Air Jordan 1 High',
      colorway: 'Chicago',
      primaryColor: 'red',
      category: 'basketball',
      gender: 'men',
      sku: 'DZ5485-612',
      releaseDate: '2022-11-19',
      imageUrl: null,
      isArchived: false,
    },
    seller: SELLER,
    sizeEu: 43,
    condition: 'used',
    priceCzk: 5890,
    saleType: 'fixed',
    status: 'active',
    description: 'Nošené třikrát, krabice v pořádku.',
    photos: ANGLES.map((angle, position) => ({
      id: id(5, position),
      angle,
      position,
      url: `https://api.example.test/api/v1/media/${angle}.webp`,
      thumbUrl: `https://api.example.test/api/v1/media/${angle}-thumb.webp`,
      width: 1600,
      height: 1200,
    })),
    aiCard: AI_CARD,
    isReserved: false,
    isOwn: false,
    otherSizes: [{ listingId: id(1, 2), sizeEu: 42.5, priceCzk: 5490, condition: 'used' }],
    version: 1,
    publishedAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-19T10:00:00.000Z',
    ...overrides,
  };
}
