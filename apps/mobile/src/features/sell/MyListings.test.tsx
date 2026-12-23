import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ListingDetail } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Network from 'expo-network';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { installFetch, type FetchMock } from '../../test/api';
import { listingDetail } from '../../test/listings';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import {
  aiCheck,
  menuItems,
  pressAlert,
  pressMenu,
  sellingServer,
  spyOnAlert,
  spyOnMenu,
} from '../../test/selling';
import { MyListings } from './MyListings';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useFocusEffect: () => undefined }));

let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;
let menu: ReturnType<typeof spyOnMenu>;
const network = jest.spyOn(Network, 'useNetworkState');
const { id } = listingDetail();

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  mockRouter = createMockRouter();
  network.mockReturnValue({ isConnected: true, isInternetReachable: true });
  fetchMock = installFetch();
  alert = spyOnAlert();
  menu = spyOnMenu();
  await saveToken('token-1');
});
afterEach(() => {
  fetchMock.mockReset();
});

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const appears = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });
const confirm = (label: string) =>
  act(async () => {
    pressAlert(alert, label);
    await Promise.resolve();
  });

/** U4 at the segment of the listing, with its menu open where it has one. */
async function renderAt(listing: Partial<ListingDetail>) {
  const own = listingDetail({ isOwn: true, ...listing });
  const api = sellingServer(fetchMock, own);
  await renderWithProviders(<MyListings />);
  await press(`segment-${own.status}`);
  await appears(`my-listing-${id}`);
  return api;
}

const params = { listingId: id };
const RESULT = { pathname: '/sell/result/[listingId]', params };
const DETAIL = { pathname: '/listing/[id]', params: { id } };
const unchecked = { aiCard: null, publishedAt: null };

describe('U4 Moje inzeráty', () => {
  it.each([
    ['active', {}, 'Aktivní', DETAIL],
    ['active', { isReserved: true }, 'Rezervováno', DETAIL],
    ['checking', { ...unchecked, latestAiCheck: aiCheck({ status: 'running' }) }, 'Kontroluje AI', RESULT],
    [
      'checking',
      { ...unchecked, latestAiCheck: aiCheck({ status: 'needs_review' }) },
      'Čeká na ruční kontrolu',
      RESULT,
    ],
    ['rejected', { ...unchecked, latestAiCheck: aiCheck({ status: 'reviewed' }) }, 'Zamítnuto', RESULT],
    ['withdrawn', {}, 'Staženo z prodeje', DETAIL],
    ['sold', {}, 'Prodáno', DETAIL],
  ] as const)('%s %j reads «%s» and opens where it belongs', async (status, listing, label, target) => {
    const api = await renderAt({ status, ...listing });
    expect(
      screen.getByLabelText(new RegExp(`Air Jordan 1 High Chicago, EU.43.*, ${label}$`)),
    ).toBeOnTheScreen();
    await press(`my-listing-${id}`);
    expect(mockRouter.push).toHaveBeenLastCalledWith(target);
    expect(api.sent('GET /me/listings').at(-1)).toBe(`GET /me/listings?status=${status}`);
  });

  it('shows the AI score only with a published result', async () => {
    await renderAt({});
    expect(screen.getByText(/ · AI 9\/10$/)).toBeOnTheScreen();
  });

  it('has the number of listings in every segment and keeps it up to date', async () => {
    await renderAt({});
    expect(screen.getByTestId('segment-active')).toHaveTextContent('Aktivní 1');
    expect(screen.getByTestId('segment-withdrawn')).toHaveTextContent('Stažené 0');
    await press(`my-listing-menu-${id}`);
    pressMenu(menu, 'Stáhnout z prodeje');
    await confirm('Stáhnout z prodeje');
    await waitFor(() => {
      expect(screen.getByTestId('segment-withdrawn')).toHaveTextContent('Stažené 1');
    });
    expect(screen.getByTestId('segment-active')).toHaveTextContent('Aktivní 0');
  });

  it('opens a draft at the step it lacks, without asking for each one', async () => {
    const api = await renderAt({ ...unchecked, status: 'draft', photos: [] });
    await waitFor(() => {
      expect(screen.getByText('Chybí 6 fotek')).toBeOnTheScreen();
    });
    await press(`my-listing-${id}`);
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/sell/photos', params });
    expect(api.sent('GET /listings/')).toEqual([]);
  });

  it('withdraws an active listing, which then moves to «Stažené»', async () => {
    const api = await renderAt({});
    await press(`my-listing-menu-${id}`);
    expect(menuItems(menu)).toEqual([
      'Upravit cenu a popis',
      'Upravit fotky',
      'Stáhnout z prodeje',
      'Zrušit',
    ]);
    pressMenu(menu, 'Upravit cenu a popis');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/listing/[id]/edit', params: { id } });
    pressMenu(menu, 'Stáhnout z prodeje');
    expect(api.sent('POST')).toEqual([]);
    await confirm('Stáhnout z prodeje');
    await appears('my-listings-empty');
    expect(screen.getByText('Žádné aktivní inzeráty')).toBeOnTheScreen();
    await press('segment-withdrawn');
    await appears(`my-listing-${id}`);
  });

  it('warns that new photos take the listing out of the catalogue', async () => {
    const api = await renderAt({});
    await press(`my-listing-menu-${id}`);
    pressMenu(menu, 'Upravit fotky');
    expect(alert).toHaveBeenLastCalledWith(
      'Upravit fotky?',
      'Inzerát zmizí z katalogu, dokud ho AI znovu nezkontroluje.',
      expect.anything(),
    );
    await confirm('Upravit fotky');
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/sell/photos', params });
    });
    expect(api.sent('POST')).toEqual([`POST /listings/${id}/reopen`]);
  });

  it.each([
    ['withdrawn', 'Upravit a vrátit do prodeje', '/sell/summary'],
    ['rejected', 'Upravit a zkusit znovu', '/sell/photos'],
  ] as const)('%s: «%s» makes it a draft again', async (status, label, pathname) => {
    await renderAt({ status, aiCard: null });
    await press(`my-listing-menu-${id}`);
    expect(menuItems(menu)).toEqual([label, 'Smazat', 'Zrušit']);
    await act(async () => {
      pressMenu(menu, label);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname, params });
    });
  });

  it('says why a listing cannot be deleted', async () => {
    const api = await renderAt({ status: 'withdrawn' });
    api.refuse('DELETE ', { status: 409, code: 'invalid_state' });
    await press(`my-listing-menu-${id}`);
    pressMenu(menu, 'Smazat');
    await confirm('Smazat');
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Inzerát s objednávkou nebo zprávami nelze smazat.',
      );
    });
    expect(screen.getByTestId(`my-listing-${id}`)).toBeOnTheScreen();
  });

  it('takes back only what still waits in the queue', async () => {
    const view = await renderAt({ ...unchecked, status: 'checking', latestAiCheck: aiCheck() });
    await press(`my-listing-menu-${id}`);
    expect(menuItems(menu)).toEqual(['Zrušit odeslání', 'Zrušit']);
    view.server.listing = { ...view.server.listing, latestAiCheck: aiCheck({ status: 'running' }) };
    await press('segment-active');
    await press('segment-checking');
    await waitFor(() => {
      expect(screen.queryByTestId(`my-listing-menu-${id}`)).toBeNull();
    });
  });

  it('offers a new listing where there is none, and does nothing without a connection', async () => {
    sellingServer(fetchMock, listingDetail({ isOwn: true }));
    const view = await renderWithProviders(<MyListings />);
    await press('segment-sold');
    await appears('my-listings-empty');
    await fireEvent.press(screen.getByRole('button', { name: 'Nový inzerát' }));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/sell/model');
    await press('segment-active');
    await appears(`my-listing-${id}`);
    network.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await view.rerender(<MyListings />);
    await press(`my-listing-menu-${id}`);
    expect(menu).not.toHaveBeenCalled();
    expect(screen.getByTestId('toast')).toHaveTextContent('Vyžaduje připojení');
  });
});
