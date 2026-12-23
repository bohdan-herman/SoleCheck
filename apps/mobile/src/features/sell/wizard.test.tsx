import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import type { ListingDetail } from '@solecheck/contracts';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { clearPendingIntent } from '../../auth/pending-intent';
import { saveToken } from '../../auth/token-store';
import { installFetch, type FetchMock } from '../../test/api';
import { listingDetail } from '../../test/listings';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import {
  aiCheck,
  draft,
  menuItems,
  pressAlert,
  pressMenu,
  sellingServer,
  spyOnAlert,
  spyOnMenu,
} from '../../test/selling';
import { DetailsScreen } from './DetailsScreen';
import { ModelScreen } from './ModelScreen';
import { PhotosStepScreen } from './PhotosStepScreen';
import { SellScreen } from './SellScreen';
import { SummaryScreen } from './SummaryScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useFocusEffect: () => undefined }));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('../../media/compress', () => ({
  isLowResolution: ({ width }: { width: number }) => width < 1080,
  preparePhoto: ({ uri }: { uri: string }) => Promise.resolve({ uri, full: 'AQID', thumb: 'AQ==' }),
}));

const DETAILS = { sizeEu: 43, condition: 'used', priceCzk: 5890 } as const;
const PHOTOS = listingDetail().photos;
const params = { listingId: listingDetail().id };

let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;
let menu: ReturnType<typeof spyOnMenu>;
const camera = jest.mocked(ImagePicker.launchCameraAsync);
const permission = jest.mocked(ImagePicker.requestCameraPermissionsAsync);

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  clearPendingIntent();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
  alert = spyOnAlert();
  menu = spyOnMenu();
  permission.mockResolvedValue({ granted: true } as ImagePicker.CameraPermissionResponse);
  camera.mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///photo.jpg', width: 4032, height: 3024 }],
  });
  await saveToken('token-1');
});
afterEach(() => {
  fetchMock.mockReset();
});

const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const appears = (id: string) =>
  waitFor(() => {
    expect(screen.getByTestId(id)).toBeOnTheScreen();
  });

describe('P0 Prodat', () => {
  it('starts a new listing and lists what is in progress with what it lacks', async () => {
    const api = sellingServer(fetchMock, draft({ ...DETAILS, photos: PHOTOS.slice(0, 4) }));
    await renderWithProviders(<SellScreen />);
    await waitFor(() => {
      expect(screen.getByText('Chybí 2 fotky')).toBeOnTheScreen();
    });
    await press(`my-listing-${params.listingId}`);
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/sell/photos', params });
    await press('new-listing');
    expect(mockRouter.push).toHaveBeenLastCalledWith('/sell/model');
    expect(api.sent('GET /me/listings')).toEqual(
      expect.arrayContaining(['GET /me/listings?status=draft', 'GET /me/listings?status=checking']),
    );
  });

  it('deletes a draft only after a confirmation', async () => {
    const api = sellingServer(fetchMock, draft());
    await renderWithProviders(<SellScreen />);
    await appears(`my-listing-menu-${params.listingId}`);
    await press(`my-listing-menu-${params.listingId}`);
    expect(alert).toHaveBeenCalledWith('Smazat koncept?', 'Tuto akci nelze vrátit.', expect.anything());
    expect(api.sent('DELETE')).toEqual([]);
    await act(async () => {
      pressAlert(alert, 'Smazat');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.queryByText('Rozpracované')).toBeNull();
    });
    expect(api.sent('DELETE')).toHaveLength(1);
  });

  it('shows what is being checked, without any result', async () => {
    const check = aiCheck({ status: 'needs_review' });
    sellingServer(fetchMock, draft({ ...DETAILS, status: 'checking', latestAiCheck: check }));
    await renderWithProviders(<SellScreen />);
    await waitFor(() => {
      expect(screen.getByText('Čeká na ruční kontrolu')).toBeOnTheScreen();
    });
    expect(screen.queryByText('Rozpracované')).toBeNull();
    await press(`my-listing-${params.listingId}`);
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/sell/result/[listingId]', params });
  });
});

describe('P1 Model', () => {
  it('offers popular models, searches and makes the draft of the chosen one', async () => {
    const api = sellingServer(fetchMock, draft());
    await renderWithProviders(<ModelScreen />);
    const { product } = draft();
    await appears(`model-${product.id}`);
    expect(api.sent('GET /products')).toEqual(['GET /products?sort=popular']);
    await fireEvent.changeText(screen.getByTestId('model-search'), 'nic');
    await appears('models-empty');
    expect(screen.getByText('Model v katalogu zatím není')).toBeOnTheScreen();
    await press('model-search-clear');
    await appears(`model-${product.id}`);
    await press(`model-${product.id}`);
    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/sell/details', params });
    });
    expect(api.sent('POST')).toEqual(['POST /listings']);
  });

  it('says when the model is no longer sold, and lets another be chosen', async () => {
    const api = sellingServer(fetchMock, draft());
    api.refuse('POST ', { status: 422, code: 'product_archived' });
    await renderWithProviders(<ModelScreen />);
    const row = `model-${draft().product.id}`;
    await appears(row);
    await press(row);
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Tento model už nelze prodávat.');
    });
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId(row)).toBeEnabled();
  });
});

describe('P2 Detaily', () => {
  async function renderDetails(listing: Partial<ListingDetail> = {}) {
    const api = sellingServer(fetchMock, draft(listing));
    await renderWithProviders(<DetailsScreen {...params} />);
    await appears('sell-details');
    return api;
  }

  it('saves size, condition, price and description with the version, then goes to the photos', async () => {
    const api = await renderDetails();
    await fireEvent.press(screen.getByLabelText('EU 42 a půl'));
    await fireEvent.press(screen.getByLabelText('Nošené'));
    await fireEvent.changeText(screen.getByTestId('price'), '2500');
    await fireEvent.changeText(screen.getByTestId('description'), 'Bez vad');
    expect(screen.getByTestId('size-hint')).toHaveTextContent(/^US .+ · UK .+ pro Jordan$/);
    await waitFor(() => {
      expect(screen.getByTestId('price-hint')).toHaveTextContent(
        'Kupující zaplatí 2\u00a0500\u00a0Kč + doprava 100\u00a0Kč. Celá částka připadne vám.',
      );
    });
    await press('details-continue');
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/sell/photos', params });
    });
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')?.[1];
    expect(JSON.parse(patch?.body as string)).toEqual({
      sizeEu: 42.5,
      condition: 'used',
      priceCzk: 2500,
      description: 'Bez vad',
    });
    expect(patch?.headers).toMatchObject({ 'if-match': '1', authorization: 'Bearer token-1' });
    expect(api.sent('PATCH')).toHaveLength(1);
  });

  it('tells what is missing when the switched-off button is pressed', async () => {
    const api = await renderDetails();
    await press('details-continue');
    for (const text of [
      'Vyberte velikost.',
      'Vyberte stav.',
      'Cena musí být mezi 100 a 500\u00a0000\u00a0Kč',
    ]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    await fireEvent.changeText(screen.getByTestId('price'), '99');
    expect(screen.getByText(/^Cena musí být mezi/)).toBeOnTheScreen();
    expect(api.sent('PATCH')).toEqual([]);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('keeps the input when the listing has changed elsewhere, and saves on the next try', async () => {
    const api = await renderDetails(DETAILS);
    api.refuse('PATCH ', { status: 409, code: 'version_conflict' });
    await fireEvent.changeText(screen.getByTestId('price'), '6000');
    await press('details-continue');
    await waitFor(() => {
      expect(screen.getByText('Inzerát se mezitím změnil. Načetli jsme aktuální verzi.')).toBeOnTheScreen();
    });
    expect(screen.getByTestId('price').props.value).toBe('6\u00a0000');
    await press('details-continue');
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalled();
    });
    expect(api.server.listing.priceCzk).toBe(6000);
  });

  it('saves what is filled in when the wizard is closed', async () => {
    const api = await renderDetails();
    await fireEvent.changeText(screen.getByTestId('price'), '3000');
    await press('wizard-close');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/sell');
    await waitFor(() => {
      expect(api.server.listing.priceCzk).toBe(3000);
    });
  });

  it('does not edit a listing that is no draft any more', async () => {
    sellingServer(fetchMock, draft({ status: 'checking' }));
    await renderWithProviders(<DetailsScreen {...params} />);
    await appears('not-a-draft');
    expect(screen.queryByTestId('price')).toBeNull();
  });
});

describe('P3 Fotky', () => {
  async function renderPhotos(listing: Partial<ListingDetail> = {}) {
    const api = sellingServer(fetchMock, draft({ ...DETAILS, ...listing }));
    await renderWithProviders(<PhotosStepScreen {...params} />);
    await appears('sell-photos');
    return api;
  }
  /** Chooses from the menu and lets the camera and the upload finish. */
  const choose = (label: string) =>
    act(async () => {
      pressMenu(menu, label);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  it('uploads each photo at once and lets go on with all six', async () => {
    const api = await renderPhotos({ photos: PHOTOS.slice(0, 5) });
    expect(screen.getByTestId('photo-count')).toHaveTextContent('5 ze 6');
    expect(screen.getByTestId('photos-continue')).toBeDisabled();
    await press('slot-box');
    expect(menuItems(menu)).toEqual(['Vyfotit', 'Vybrat z galerie', 'Zrušit']);
    await choose('Vyfotit');
    await appears('slot-box-done');
    expect(api.sent('PUT')).toEqual([`PUT /listings/${params.listingId}/photos/box`]);
    const body = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1];
    expect(body?.body).toBeInstanceOf(FormData);
    // The boundary is known only to fetch itself.
    expect(body?.headers).not.toHaveProperty('content-type');
    expect(screen.getByTestId('photo-count')).toHaveTextContent('6 ze 6');
    await press('photos-continue');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/sell/summary', params });
  });

  it('keeps a refused photo on its slot and sends it again on a tap', async () => {
    const api = await renderPhotos();
    api.refuse('PUT /photos/side', { status: 413, code: 'payload_too_large' });
    await press('slot-side');
    await choose('Vyfotit');
    await waitFor(() => {
      expect(screen.getByText('Bok: Fotka je příliš velká')).toBeOnTheScreen();
    });
    expect(screen.getByLabelText('Fotka Bok, nenahráno, Fotka je příliš velká')).toBeOnTheScreen();
    await press('slot-side');
    await appears('slot-side-done');
    expect(camera).toHaveBeenCalledTimes(1);
    expect(api.sent('PUT')).toHaveLength(2);
  });

  it('shows, replaces and removes a photo', async () => {
    const api = await renderPhotos({ photos: PHOTOS });
    await press('slot-toe');
    expect(menuItems(menu)).toEqual(['Zobrazit', 'Nahradit', 'Odebrat', 'Zrušit']);
    await choose('Zobrazit');
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/listing/[id]/photos',
      params: { id: params.listingId, photo: 1 },
    });
    await choose('Odebrat');
    await waitFor(() => {
      expect(screen.getByLabelText('Fotka Špička, prázdné')).toBeOnTheScreen();
    });
    expect(api.sent('DELETE')).toEqual([`DELETE /listings/${params.listingId}/photos/toe`]);
  });

  it('leads to the settings without a permission for the camera', async () => {
    permission.mockResolvedValue({ granted: false } as ImagePicker.CameraPermissionResponse);
    await renderPhotos();
    await press('slot-side');
    await choose('Vyfotit');
    expect(alert).toHaveBeenCalledWith(
      'Povolte přístup k fotoaparátu v Nastavení',
      expect.any(String),
      expect.anything(),
    );
    expect(camera).not.toHaveBeenCalled();
  });

  it('warns about a small photo and repeats what the last check said until it is replaced', async () => {
    const check = aiCheck({
      status: 'reviewed',
      angleChecks: [
        { angle: 'sole', status: 'unusable', noteCs: 'fotka je rozmazaná' },
        { angle: 'toe', status: 'warn', noteCs: null },
        { angle: 'side', status: 'ok', noteCs: 'v pořádku' },
      ],
    });
    await renderPhotos({ photos: PHOTOS, latestAiCheck: check });
    expect(screen.getByText('Podrážka: fotka je rozmazaná')).toBeOnTheScreen();
    expect(screen.getByText('Špička: fotka není dost čitelná, zkuste ostřejší')).toBeOnTheScreen();
    expect(screen.queryByText(/v pořádku/)).toBeNull();
    camera.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///small.jpg', width: 800, height: 600 }],
    });
    await press('slot-sole');
    await choose('Nahradit');
    await choose('Vyfotit');
    await waitFor(() => {
      expect(screen.queryByText('Podrážka: fotka je rozmazaná')).toBeNull();
    });
    expect(screen.getByText(/^Podrážka: fotka má nízké rozlišení/)).toBeOnTheScreen();
  });
});

describe('P4 Souhrn', () => {
  async function renderSummary() {
    const api = sellingServer(fetchMock, draft({ ...DETAILS, photos: PHOTOS }));
    await renderWithProviders(<SummaryScreen {...params} />);
    await appears('sell-summary');
    return api;
  }

  it('shows everything and sends it to be checked once', async () => {
    const api = await renderSummary();
    expect(screen.getByText('EU 43 · Nošené')).toBeOnTheScreen();
    expect(screen.getByText('5\u00a0890\u00a0Kč')).toBeOnTheScreen();
    await press('edit-details');
    expect(mockRouter.dismissTo).toHaveBeenLastCalledWith({ pathname: '/sell/details', params });
    await press('submit');
    await waitFor(() => {
      expect(api.sent('POST')).toEqual([`POST /listings/${params.listingId}/submit`]);
    });
    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/sell/result/[listingId]', params });
    });
    expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1);
  });

  it('explains the daily limit and keeps the draft', async () => {
    const api = await renderSummary();
    api.refuse('POST /submit', { status: 429, code: 'ai_daily_cap', headers: { 'retry-after': '3600' } });
    await press('submit');
    await waitFor(() => {
      expect(screen.getByTestId('submit-error')).toHaveTextContent(
        'Dnešní limit AI kontrol je vyčerpán. Koncept zůstane uložený, zkuste to zítra.',
      );
    });
    expect(screen.getByTestId('submit')).toBeEnabled();
  });

  it('leads back to the photos when some are missing', async () => {
    const api = await renderSummary();
    api.refuse('POST /submit', { status: 422, code: 'photos_incomplete' });
    await press('submit');
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Chybí některé fotky.');
    });
    expect(mockRouter.dismissTo).toHaveBeenLastCalledWith({ pathname: '/sell/photos', params });
  });

  it('asks for the e-mail to be confirmed', async () => {
    const api = await renderSummary();
    api.refuse('POST /submit', { status: 403, code: 'email_not_verified' });
    await press('submit');
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith('/verify-required');
    });
  });
});
