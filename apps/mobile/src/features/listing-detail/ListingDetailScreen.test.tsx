import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ListingDetail, Me } from '@solecheck/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Network from 'expo-network';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { peekPendingIntent, clearPendingIntent } from '../../auth/pending-intent';
import { apiError, installFetch, json, ME, type FetchMock } from '../../test/api';
import { useCart } from '../../state/cart';
import { cartItem, resetCart } from '../../test/cart';
import { AI_CARD, listingDetail } from '../../test/listings';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { AiInfoSheet } from './AiInfoSheet';
import { ListingDetailScreen } from './ListingDetailScreen';
import { PhotosScreen } from './PhotosScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const CONFIG = {
  shippingFeeCzk: 100,
  reservationMinutes: 20,
  payoutMinCzk: 500,
  autoDeliveryDays: 14,
  aiReviewThresholdPct: 80,
  shippingMethods: ['zasilkovna'],
  termsVersion: '2026-01',
  stripePublishableKeyHint: 'pk_test',
};

let fetchMock: FetchMock;
let answer: () => Response;
let configAnswer: () => Response;
const network = jest.spyOn(Network, 'useNetworkState');

beforeEach(async () => {
  resetMock();
  await resetCart();
  clearPendingIntent();
  mockRouter = createMockRouter();
  network.mockReturnValue({ isConnected: true, isInternetReachable: true });
  configAnswer = () => json(200, CONFIG);
  fetchMock = installFetch();
});
afterEach(() => {
  fetchMock.mockReset();
});

const listingCalls = () =>
  fetchMock.mock.calls.filter(([input]) => (input as string).includes('/api/v1/listings/'));

/** Renders C5 for a guest, or for `user` when given. */
async function renderDetail(listing: Partial<ListingDetail> = {}, user?: Partial<Me>) {
  const detail = listingDetail(listing);
  answer = () => json(200, detail);
  if (user) await saveToken('token-1');
  fetchMock.mockImplementation((input) => {
    const { pathname } = new URL(input as string);
    if (pathname.endsWith('/me')) return Promise.resolve(json(200, { ...ME, ...user }));
    if (pathname.endsWith('/config')) return Promise.resolve(configAnswer());
    return Promise.resolve(answer());
  });
  const view = await renderWithProviders(<ListingDetailScreen id={detail.id} />);
  await waitFor(() => {
    expect(screen.queryByTestId('detail-loading')).toBeNull();
  });
  return view;
}
const press = (id: string) => fireEvent.press(screen.getByTestId(id));

describe('C5 Detail inzerátu', () => {
  it('shows the pair, its sizes, price with shipping, seller and parameters', async () => {
    await renderDetail();
    expect(screen.getByRole('header', { name: 'Air Jordan 1 High „Chicago“' })).toBeOnTheScreen();
    expect(screen.getByText('Jordan · SKU DZ5485-612')).toBeOnTheScreen();
    expect(screen.getByText('5\u00a0890\u00a0Kč')).toBeOnTheScreen();
    await waitFor(() => {
      expect(screen.getByText('+ doprava 100\u00a0Kč')).toBeOnTheScreen();
    });
    expect(screen.getByText('Velikost EU 43')).toBeOnTheScreen();
    expect(screen.getByText(/^US \d+(,5)? · UK \d+(,5)?$/)).toBeOnTheScreen();
    expect(screen.getByText('Petr Svoboda')).toBeOnTheScreen();
    expect(screen.getByText('Na SoleCheck od 2026')).toBeOnTheScreen();
    for (const parameter of [
      'Kategorie, Basketbal',
      'Pohlaví, Pánské',
      'Barva, Červená',
      'Rok vydání, 2022',
    ]) {
      expect(screen.getByLabelText(parameter)).toBeOnTheScreen();
    }
  });

  it('leaves out what is not there: shipping, description, year, other offers', async () => {
    configAnswer = () => apiError(500, 'internal_error');
    const { product } = listingDetail();
    await renderDetail({ description: null, otherSizes: [], product: { ...product, releaseDate: null } });
    expect(screen.queryByText(/doprava/)).toBeNull();
    expect(screen.queryByTestId('description')).toBeNull();
    expect(screen.queryByText('Rok vydání')).toBeNull();
    expect(screen.queryByTestId('other-offers')).toBeNull();
  });

  it('opens a photo at its place and another offer of the model', async () => {
    const { id, otherSizes } = listingDetail();
    await renderDetail();
    expect(screen.getByTestId('gallery-page', { includeHiddenElements: true })).toHaveTextContent('1 / 6');
    await fireEvent.press(screen.getByLabelText('Fotka 3 ze 6, Pata'));
    expect(mockRouter.push).toHaveBeenLastCalledWith({
      pathname: '/listing/[id]/photos',
      params: { id, photo: 2 },
    });
    const other = otherSizes[0]?.listingId ?? '';
    await press(`offer-${other}`);
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/listing/[id]', params: { id: other } });
  });

  it('stays whole when photos are missing or broken', async () => {
    await renderDetail();
    await fireEvent(screen.getByTestId('gallery-photo-0-image'), 'error', { nativeEvent: { error: '404' } });
    expect(screen.queryByTestId('gallery-photo-0-image')).toBeNull();
    expect(screen.getByTestId('buyer-bar')).toBeOnTheScreen();
  });

  it('shows a listing without any photos', async () => {
    await renderDetail({ photos: [] });
    expect(screen.getByTestId('gallery-empty')).toBeOnTheScreen();
  });

  it('cuts a long description until asked for all of it', async () => {
    await renderDetail();
    expect(screen.queryByTestId('description-more')).toBeNull();
    await fireEvent(screen.getByTestId('description-measure', { includeHiddenElements: true }), 'layout', {
      nativeEvent: { layout: { height: 900 } },
    });
    expect(screen.getByTestId('description').props.numberOfLines).toBe(4);
    await press('description-more');
    expect(screen.getByTestId('description').props.numberOfLines).toBeUndefined();
    expect(screen.queryByTestId('description-more')).toBeNull();
  });

  it('says a listing is not available, and leads back to the catalogue', async () => {
    answer = () => apiError(404, 'not_found');
    fetchMock.mockImplementation(() => Promise.resolve(answer()));
    await renderWithProviders(<ListingDetailScreen id={listingDetail().id} />);
    await waitFor(() => {
      expect(screen.getByText('Inzerát není dostupný')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Zpět do katalogu' }));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
  });

  it('shows a failed load with a retry', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(apiError(500, 'internal_error')));
    await renderWithProviders(<ListingDetailScreen id={listingDetail().id} />);
    await waitFor(() => {
      expect(screen.getByTestId('detail-error')).toBeOnTheScreen();
    });
    fetchMock.mockImplementation(() => Promise.resolve(json(200, listingDetail())));
    await fireEvent.press(screen.getByRole('button', { name: 'Zkusit znovu' }));
    await waitFor(() => {
      expect(screen.getByTestId('detail')).toBeOnTheScreen();
    });
  });
});

describe('AI card (design.md § 8.6)', () => {
  it('rounds the estimate down and lists defects that open their photo', async () => {
    await renderDetail();
    expect(screen.getByLabelText('AI odhad pravosti 97 procent')).toBeOnTheScreen();
    expect(screen.getByLabelText('Stav 9 z 10, výborný')).toBeOnTheScreen();
    expect(screen.getByText('Ověřeno AI')).toBeOnTheScreen();
    expect(screen.getByText('Kontrola 12. 3. 2025 · gemini-test')).toBeOnTheScreen();
    expect(screen.getByText('Špička · drobná')).toBeOnTheScreen();
    await press('defect-toe');
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: { id: listingDetail().id, photo: 1 } }),
    );
  });

  it('says when a person checked it, and when there is nothing to list', async () => {
    await renderDetail({
      aiCard: { ...AI_CARD, verdict: 'suspicious', reviewedByHuman: true, defects: [], conditionScore: 4 },
    });
    expect(screen.getByText('Ověřeno ručně')).toBeOnTheScreen();
    expect(screen.queryByText('Ověřeno AI')).toBeNull();
    expect(screen.getByText('Zkontrolováno týmem SoleCheck')).toBeOnTheScreen();
    expect(screen.getByText('Bez viditelných vad')).toBeOnTheScreen();
    expect(screen.getByText('stav · Opotřebený')).toBeOnTheScreen();
  });

  it('says who checked a published pair the AI has no result for', async () => {
    await renderDetail({ aiCard: null });
    expect(screen.getByText('Ověřeno ručně')).toBeOnTheScreen();
    expect(screen.getByText('Zkontrolováno týmem SoleCheck')).toBeOnTheScreen();
    expect(screen.queryByText('Ověřeno AI')).toBeNull();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('is absent without a check, and explains itself in a sheet', async () => {
    await renderDetail({ aiCard: null, status: 'withdrawn' });
    expect(screen.queryByTestId('ai-card')).toBeNull();
    expect(screen.queryByTestId('manual-check-card')).toBeNull();
    const view = await renderDetail();
    await press('ai-info');
    expect(mockRouter.push).toHaveBeenCalledWith('/ai-info');
    await view.unmount();
    await renderWithProviders(<AiInfoSheet />);
    expect(screen.getByText(/odhad z fotek, ne záruka pravosti/)).toBeOnTheScreen();
  });
});

describe('actions of C5', () => {
  const CHAT = `/chat/new?listingId=${listingDetail().id}`;

  it('sends a guest who wants to write to the seller through A0', async () => {
    await renderDetail();
    await press('cta-chat');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/login-required', params: { reason: 'chat' } });
    expect(peekPendingIntent()).toEqual({ reason: 'chat', href: CHAT });
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('sends an unverified user through A6', async () => {
    await renderDetail({}, { emailVerified: false });
    await press('cta-chat');
    expect(mockRouter.push).toHaveBeenCalledWith('/verify-required');
  });

  it('opens the conversation with the seller', async () => {
    await renderDetail({}, {});
    await press('cta-chat');
    expect(mockRouter.push).toHaveBeenCalledWith(CHAT);
  });

  it('puts the pair into the cart of a guest, once, and leads there', async () => {
    await renderDetail();
    const calls = fetchMock.mock.calls.length;
    await press('cta-cart');
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent(/Přidáno do košíku/);
    });
    expect(useCart.getState().items).toEqual([
      expect.objectContaining({ listingId: listingDetail().id, priceCzk: 5890, sizeEu: 43 }),
    ]);
    expect(fetchMock.mock.calls).toHaveLength(calls);
    expect(screen.getByTestId('cta-cart')).toHaveTextContent('V košíku · Zobrazit');
    await press('cta-cart');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/cart');
    expect(useCart.getState().items).toHaveLength(1);
  });

  it('leaves a reserved pair that is in the cart for the cart to explain', async () => {
    const pair = cartItem(1, { listingId: listingDetail().id });
    await useCart.getState().add(pair);
    await renderDetail({ isReserved: true });
    expect(screen.queryByText(/Někdo tento pár právě kupuje/)).toBeNull();
    expect(screen.getByTestId('cta-cart')).toBeEnabled();
  });

  it('lets nobody buy a reserved pair, but still write about it', async () => {
    await renderDetail({ isReserved: true });
    expect(screen.getByText('Rezervováno')).toBeOnTheScreen();
    expect(screen.getByText(/Někdo tento pár právě kupuje/)).toBeOnTheScreen();
    expect(screen.getByTestId('cta-cart')).toBeDisabled();
    expect(screen.getByTestId('cta-chat')).toBeEnabled();
  });

  it('replaces the bar of a sold pair with a notice and keeps the AI card', async () => {
    await renderDetail({ status: 'sold' });
    expect(screen.getByText('Tento pár je prodaný.')).toBeOnTheScreen();
    expect(screen.queryByTestId('buyer-bar')).toBeNull();
    expect(screen.getByTestId('ai-card')).toBeOnTheScreen();
  });

  it('asks for the listing with the session of its owner', async () => {
    await renderDetail({ isOwn: true }, {});
    expect(screen.queryByTestId('buyer-bar')).toBeNull();
    const headers = listingCalls().at(-1)?.[1]?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer token-1');
  });

  it('disables everything that needs the network when it goes away', async () => {
    const view = await renderDetail();
    network.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await view.rerender(<ListingDetailScreen id={listingDetail().id} />);
    expect(screen.getByTestId('offline-banner')).toBeOnTheScreen();
    expect(screen.getByTestId('cta-chat')).toBeDisabled();
    expect(screen.getByTestId('cta-cart')).toBeDisabled();
    expect(screen.getByText('Vyžaduje připojení')).toBeOnTheScreen();
  });
});

describe('C6 Galerie', () => {
  async function renderPhotos(initialPosition: number) {
    fetchMock.mockImplementation(() => Promise.resolve(json(200, listingDetail())));
    await renderWithProviders(<PhotosScreen id={listingDetail().id} initialPosition={initialPosition} />);
    await waitFor(() => {
      expect(screen.getByTestId('photos-area')).toBeOnTheScreen();
    });
    await fireEvent(screen.getByTestId('photos-area'), 'layout', {
      nativeEvent: { layout: { height: 600 } },
    });
  }

  it('opens at the photo it came from, with the defects of that angle', async () => {
    await renderPhotos(1);
    expect(screen.getByTestId('photos-caption')).toHaveTextContent('Špička · 2/6');
    expect(screen.getByText('Zvrásnění špičky · drobná')).toBeOnTheScreen();
    await press('photos-close');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('turns pages for a screen reader and survives a wild position', async () => {
    await renderPhotos(99);
    expect(screen.getByTestId('photos-caption')).toHaveTextContent('Krabice · 6/6');
  });

  it('retries a photo that did not load', async () => {
    await renderPhotos(0);
    await fireEvent(screen.getByTestId('photo-0-image'), 'error', { nativeEvent: { error: '404' } });
    await press('photo-0-retry');
    expect(screen.getByTestId('photo-0-image')).toBeOnTheScreen();
    await fireEvent(screen.getByTestId('photo-0'), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    });
    expect(screen.getByTestId('photos-caption')).toHaveTextContent('Špička · 2/6');
  });
});
