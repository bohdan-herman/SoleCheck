import { jest } from '@jest/globals';
import type { AiCheck, ListingDetail, MyListingSummary } from '@solecheck/contracts';
import { ActionSheetIOS, Alert } from 'react-native';
import { apiError, json, ME, noContent, type FetchMock } from './api';
import { listingDetail } from './listings';

export const CONFIG = {
  shippingFeeCzk: 100,
  reservationMinutes: 20,
  payoutMinCzk: 200,
  autoDeliveryDays: 14,
  aiReviewThresholdPct: 90,
  shippingMethods: ['zasilkovna'],
  termsVersion: '2026-01',
  stripePublishableKeyHint: 'pk_test',
};

export function aiCheck(overrides: Partial<AiCheck> = {}): AiCheck {
  return {
    id: '0193f0a0-0000-7000-8000-0000000000c1',
    listingId: listingDetail().id,
    status: 'queued',
    authenticityPct: null,
    conditionScore: null,
    verdict: null,
    defects: [],
    angleChecks: [],
    labelSkuRead: null,
    summaryCs: null,
    reviewReason: null,
    reviewNote: null,
    reviewedByHuman: false,
    attempts: 0,
    modelVersion: 'mock-p1',
    durationMs: null,
    createdAt: '2026-12-21T10:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

export function summaryOf(listing: ListingDetail): MyListingSummary {
  const { id, product, sizeEu, condition, priceCzk, status, isReserved, photos, publishedAt, createdAt } =
    listing;
  return {
    id,
    product: { id: product.id, brand: product.brand, model: product.model, colorway: product.colorway },
    sizeEu,
    condition,
    priceCzk,
    status,
    isReserved,
    thumbUrl: photos[0]?.thumbUrl ?? null,
    aiConditionScore: listing.aiCard?.conditionScore ?? null,
    aiAuthenticityPct: listing.aiCard?.authenticityPct ?? null,
    aiCheckStatus: listing.latestAiCheck?.status ?? null,
    photosCount: photos.length,
    publishedAt,
    createdAt,
  };
}

const NO_LISTINGS = { draft: 0, checking: 0, active: 0, sold: 0, rejected: 0, withdrawn: 0 };

/** An empty draft, as P1 leaves it. */
export function draft(overrides: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({
    status: 'draft',
    isOwn: true,
    sizeEu: null,
    condition: null,
    priceCzk: null,
    description: null,
    photos: [],
    aiCard: null,
    latestAiCheck: null,
    publishedAt: null,
    otherSizes: [],
    ...overrides,
  });
}

type Refusal = { status: number; code: string; headers?: Record<string, string> };

/**
 * The seller's side of the API with one listing in memory. `refuse` makes the
 * next matching request fail, e.g. `refuse('POST /submit', { … })`.
 */
export function sellingServer(fetchMock: FetchMock, initial: ListingDetail) {
  const server = { listing: initial, exists: true };
  const refusals = new Map<string, Refusal>();
  const requests: string[] = [];

  const answer = (method: string, action: string, init?: RequestInit): Response => {
    const refusal = refusals.get(`${method} ${action}`);
    if (refusal) {
      refusals.delete(`${method} ${action}`);
      return apiError(refusal.status, refusal.code, refusal.headers);
    }
    const { listing } = server;
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Partial<ListingDetail>) : {};
    const angle = /^\/photos\/(\w+)$/.exec(action)?.[1];
    const change = (patch: Partial<ListingDetail>) => {
      server.listing = { ...listing, ...patch, version: listing.version + 1 };
      return json(200, server.listing);
    };
    if (angle !== undefined) {
      const all = listingDetail().photos;
      const photo = all.find((item) => item.angle === angle);
      const others = listing.photos.filter((item) => item.angle !== angle);
      server.listing = {
        ...listing,
        photos:
          method === 'PUT' && photo ? [...others, photo].sort((a, b) => a.position - b.position) : others,
      };
      return method === 'PUT' ? json(200, photo) : noContent();
    }
    if (method === 'PATCH') return change(body);
    if (method === 'DELETE') {
      server.exists = false;
      return noContent();
    }
    if (action === '/submit') {
      const check = aiCheck({ listingId: listing.id });
      server.listing = { ...listing, status: 'checking', latestAiCheck: check };
      return json(202, check);
    }
    if (action === '/withdraw') return change({ status: 'withdrawn', aiCard: null });
    if (action === '/reopen' || action === '/unsubmit') return change({ status: 'draft', aiCard: null });
    if (action === '/ai-checks')
      return json(200, { items: listing.latestAiCheck ? [listing.latestAiCheck] : [] });
    return json(method === 'POST' ? 201 : 200, listing);
  };

  fetchMock.mockImplementation((input, init) => {
    const url = new URL(input as string);
    const path = url.pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    requests.push(`${method} ${path}${url.search}`);
    if (path === '/me') return Promise.resolve(json(200, ME));
    if (path === '/config') return Promise.resolve(json(200, CONFIG));
    if (path === '/products') {
      const items = url.searchParams.get('q') === 'nic' ? [] : [server.listing.product];
      return Promise.resolve(json(200, { items, nextCursor: null }));
    }
    if (path === '/me/listings') {
      const statuses = url.searchParams.getAll('status');
      const shown = server.exists && statuses.includes(server.listing.status);
      return Promise.resolve(
        json(200, {
          items: shown ? [summaryOf(server.listing)] : [],
          nextCursor: null,
          counts: { ...NO_LISTINGS, ...(server.exists ? { [server.listing.status]: 1 } : {}) },
        }),
      );
    }
    if (!server.exists) return Promise.resolve(apiError(404, 'not_found'));
    return Promise.resolve(answer(method, path.replace(/^\/listings(\/[0-9a-f-]{36})?/, ''), init));
  });

  return {
    server,
    requests,
    refuse: (request: string, refusal: Refusal) => {
      refusals.set(request, refusal);
    },
    sent: (prefix: string) => requests.filter((request) => request.startsWith(prefix)),
  };
}

/** Presses a button of the last system alert. */
export function pressAlert(alert: ReturnType<typeof spyOnAlert>, label: string): void {
  const buttons = alert.mock.calls.at(-1)?.[2] ?? [];
  const button = buttons.find(({ text }) => text === label);
  if (!button) throw new Error(`no «${label}» in ${buttons.map(({ text }) => text).join(', ')}`);
  button.onPress?.();
}

export const spyOnAlert = () => jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

export const spyOnMenu = () =>
  jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => undefined);

/** The items of the last action sheet, «Zrušit» included. */
export function menuItems(menu: ReturnType<typeof spyOnMenu>): string[] {
  return menu.mock.calls.at(-1)?.[0].options ?? [];
}

export function pressMenu(menu: ReturnType<typeof spyOnMenu>, label: string): void {
  const index = menuItems(menu).indexOf(label);
  if (index < 0) throw new Error(`no «${label}» in ${menuItems(menu).join(', ')}`);
  menu.mock.calls.at(-1)?.[1](index);
}
