import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ListingDetail } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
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
import { EditListingSheet } from '../sell/EditListingSheet';
import { ListingDetailScreen } from './ListingDetailScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;
let menu: ReturnType<typeof spyOnMenu>;
const { id } = listingDetail();

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  mockRouter = createMockRouter();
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

describe('C5 of the owner', () => {
  async function renderOwn(listing: Partial<ListingDetail> = {}) {
    const api = sellingServer(fetchMock, listingDetail({ isOwn: true, ...listing }));
    await renderWithProviders(<ListingDetailScreen id={id} />);
    await appears('detail');
    return api;
  }

  it('withdraws after a confirmation and then offers the way back', async () => {
    const api = await renderOwn();
    await press('cta-withdraw');
    expect(api.sent('POST')).toEqual([]);
    await confirm('Stáhnout z prodeje');
    await appears('cta-reopen');
    expect(screen.getByText('Staženo z prodeje')).toBeOnTheScreen();
    await press('cta-reopen');
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/sell/summary', params: { listingId: id } });
    });
    expect(api.sent('POST')).toEqual([`POST /listings/${id}/withdraw`, `POST /listings/${id}/reopen`]);
  });

  it('does not withdraw a pair somebody is paying for', async () => {
    const api = await renderOwn();
    api.refuse('POST /withdraw', { status: 409, code: 'reserved' });
    await press('cta-withdraw');
    await confirm('Stáhnout z prodeje');
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Inzerát se právě kupuje, teď ho stáhnout nelze.',
      );
    });
    expect(screen.getByTestId('cta-withdraw')).toBeEnabled();
  });

  it('edits the price on a sheet, and photos only through a new check', async () => {
    const api = await renderOwn();
    await press('cta-edit');
    expect(menuItems(menu)).toEqual(['Cena a popis', 'Fotky', 'Zrušit']);
    pressMenu(menu, 'Cena a popis');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/listing/[id]/edit', params: { id } });
    pressMenu(menu, 'Fotky');
    expect(alert).toHaveBeenLastCalledWith(
      'Upravit fotky?',
      'Inzerát zmizí z katalogu, dokud ho AI znovu nezkontroluje.',
      expect.anything(),
    );
    await confirm('Upravit fotky');
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenLastCalledWith({
        pathname: '/sell/photos',
        params: { listingId: id },
      });
    });
    expect(api.sent('POST')).toEqual([`POST /listings/${id}/reopen`]);
  });

  it('deletes a withdrawn listing', async () => {
    const api = await renderOwn({ status: 'withdrawn' });
    await press('cta-delete');
    await confirm('Smazat');
    await waitFor(() => {
      expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });
    expect(api.sent('DELETE')).toEqual([`DELETE /listings/${id}`]);
  });

  it('leads from the state of the check to its result', async () => {
    await renderOwn({ status: 'checking', aiCard: null, latestAiCheck: aiCheck({ status: 'needs_review' }) });
    expect(screen.getByTestId('status-bar')).toHaveTextContent(/^Stav: Čeká na ruční kontrolu/);
    await press('cta-status');
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/sell/result/[listingId]',
      params: { listingId: id },
    });
  });

  it('leads from a draft to the step it lacks', async () => {
    await renderOwn({ status: 'draft', aiCard: null, photos: [] });
    await press('cta-status');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/sell/photos', params: { listingId: id } });
  });
});

describe('«Cena a popis»', () => {
  async function renderSheet() {
    const api = sellingServer(fetchMock, listingDetail({ isOwn: true }));
    await renderWithProviders(<EditListingSheet listingId={id} />);
    await appears('price');
    return api;
  }

  it('saves only what has changed', async () => {
    const api = await renderSheet();
    await fireEvent.changeText(screen.getByTestId('price'), '99');
    expect(screen.getByTestId('edit-save')).toBeDisabled();
    expect(screen.getByText(/^Cena musí být mezi/)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('price'), '4990');
    await press('edit-save');
    await waitFor(() => {
      expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')?.[1];
    expect(JSON.parse(patch?.body as string)).toEqual({ priceCzk: 4990 });
    expect(api.server.listing.priceCzk).toBe(4990);
  });

  it('keeps what was typed when the listing has changed elsewhere', async () => {
    const api = await renderSheet();
    api.refuse('PATCH ', { status: 409, code: 'version_conflict' });
    await fireEvent.changeText(screen.getByTestId('price'), '4990');
    await press('edit-save');
    await appears('edit-error');
    expect(screen.getByTestId('price').props.value).toBe('4\u00a0990');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});
