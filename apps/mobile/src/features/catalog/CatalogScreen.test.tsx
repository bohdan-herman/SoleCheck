import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Network from 'expo-network';
import { AccessibilityInfo } from 'react-native';
import { EMPTY_FILTER } from './filter';
import { useCatalogStore } from '../../state/catalog';
import { apiError, installFetch, json, urlOf, type FetchMock } from '../../test/api';
import { listingCard, listingPage } from '../../test/listings';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { CatalogScreen } from './CatalogScreen';
import { SortSheet } from './SortSheet';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let fetchMock: FetchMock;
const network = jest.spyOn(Network, 'useNetworkState');
const ONLINE = { isConnected: true, isInternetReachable: true };
const OFFLINE = { isConnected: false, isInternetReachable: false };

beforeEach(() => {
  mockRouter = createMockRouter();
  fetchMock = installFetch();
  network.mockReturnValue(ONLINE);
  useCatalogStore.setState({ searchText: '', q: '', filter: EMPTY_FILTER, sort: 'newest' });
});
afterEach(() => {
  fetchMock.mockReset();
  jest.useRealTimers();
});

/** The query of the n-th request. */
const queryOf = (call: number) => new URL(urlOf(fetchMock, call)).searchParams;

async function renderLoaded(...pages: ReturnType<typeof listingPage>[]) {
  for (const page of pages) fetchMock.mockResolvedValueOnce(json(200, page));
  const view = await renderWithProviders(<CatalogScreen />);
  await waitFor(() => {
    expect(screen.queryByTestId('card-skeleton')).toBeNull();
  });
  return view;
}

describe('C1 Katalog: states (design.md § 6.2)', () => {
  it('shows skeleton cards while loading, then the pairs and their total', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderWithProviders(<CatalogScreen />);
    expect(screen.getAllByTestId('card-skeleton').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('catalog-total')).toBeNull();

    await act(async () => {
      answer(json(200, listingPage([listingCard(1), listingCard(2)], { total: 128 })));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('catalog-total')).toHaveTextContent('128 párů');
    });
    expect(announce).toHaveBeenCalledWith('128 párů');
    expect(queryOf(0).get('sort')).toBe('newest');
  });

  it('describes a pair in one sentence and opens its detail', async () => {
    const card = listingCard(1, { sizeEu: 42.5, isReserved: true });
    await renderLoaded(listingPage([card]));
    const pair = screen.getByRole('button', {
      name: 'Air Jordan 1 High Chicago, velikost EU 42 a půl, nošené, 5\u00a0890 korun, ověřeno AI, stav 9 z 10, rezervováno',
    });
    expect(within(pair).getByText('EU 42,5 · nošené')).toBeOnTheScreen();
    expect(within(pair).getByText('9/10')).toBeOnTheScreen();
    expect(within(pair).getByText('Rezervováno')).toBeOnTheScreen();
    await fireEvent.press(pair);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/listing/[id]', params: { id: card.id } });
  });

  it('keeps a pair whose photo is missing or does not load', async () => {
    const missing = listingCard(1, { thumbUrl: null, aiConditionScore: null });
    const broken = listingCard(2);
    await renderLoaded(listingPage([missing, broken]));
    expect(screen.queryByTestId(`photo-${missing.id}-image`)).toBeNull();
    await fireEvent(screen.getByTestId(`photo-${broken.id}-image`), 'error', {
      nativeEvent: { error: '404' },
    });
    expect(screen.queryByTestId(`photo-${broken.id}-image`)).toBeNull();
    expect(screen.getByTestId(`listing-${broken.id}`)).toBeOnTheScreen();
  });

  it('invites to sell when there is nothing at all', async () => {
    await renderLoaded(listingPage([]));
    expect(screen.getByText('Zatím tu nic není')).toBeOnTheScreen();
    expect(screen.getByTestId('catalog-total')).toHaveTextContent('0 párů');
    await fireEvent.press(screen.getByRole('button', { name: 'Prodat boty' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/sell');
  });

  it('offers to drop the filters, but keeps the search', async () => {
    useCatalogStore.setState({
      searchText: 'dunk',
      q: 'dunk',
      filter: { ...EMPTY_FILTER, brands: ['Nike'] },
    });
    await renderLoaded(listingPage([]), listingPage([listingCard(1)]));
    expect(screen.getByText('Zkuste upravit filtr nebo hledaný výraz.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Zrušit filtry' }));
    await waitFor(() => {
      expect(screen.getByTestId('catalog-total')).toHaveTextContent('1 pár');
    });
    expect(queryOf(1).toString()).toBe('q=dunk&sort=newest');
  });

  it('offers to drop the search when only that is in effect', async () => {
    useCatalogStore.setState({ searchText: 'xyz', q: 'xyz' });
    await renderLoaded(listingPage([]), listingPage([listingCard(1)]));
    expect(screen.getByText('Zkuste jiný výraz.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Zrušit hledání' }));
    await waitFor(() => {
      expect(queryOf(1).toString()).toBe('sort=newest');
    });
    expect(screen.getByTestId('catalog-search').props.value).toBe('');
  });

  it.each([
    [apiError(500, 'internal_error'), 'Kód chyby: req-1'],
    [apiError(429, 'rate_limited', { 'retry-after': '30' }), 'Moc rychle. Zkuste to za 30 s.'],
  ])('shows a failed load with a retry', async (response, text) => {
    fetchMock.mockResolvedValueOnce(response);
    await renderWithProviders(<CatalogScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('catalog-error')).toBeOnTheScreen();
    });
    expect(screen.getByText('Něco se pokazilo')).toBeOnTheScreen();
    expect(screen.getByText(text)).toBeOnTheScreen();
    fetchMock.mockResolvedValueOnce(json(200, listingPage([listingCard(1)])));
    await fireEvent.press(screen.getByRole('button', { name: 'Zkusit znovu' }));
    await waitFor(() => {
      expect(screen.getByTestId('catalog-total')).toHaveTextContent('1 pár');
    });
  });

  it('keeps the loaded pairs offline, under the banner', async () => {
    const view = await renderLoaded(listingPage([listingCard(1)]));
    expect(screen.queryByTestId('offline-banner')).toBeNull();
    network.mockReturnValue(OFFLINE);
    await view.rerender(<CatalogScreen />);
    expect(screen.getByTestId('offline-banner')).toHaveTextContent('Jste offline. Zobrazujeme uložená data.');
    expect(screen.getByTestId(`listing-${listingCard(1).id}`)).toBeOnTheScreen();
  });

  it('says when the catalogue comes if there is nothing stored', async () => {
    network.mockReturnValue(OFFLINE);
    await renderWithProviders(<CatalogScreen />);
    expect(screen.getByText('Katalog se načte, až budete online.')).toBeOnTheScreen();
    expect(screen.queryByTestId('card-skeleton')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('C1 Katalog: search, chips and sort', () => {
  it('searches 300 ms after the last keystroke and ignores a single character', async () => {
    await renderLoaded(listingPage([listingCard(1)]));
    fetchMock.mockImplementation(() => Promise.resolve(json(200, listingPage([]))));
    jest.useFakeTimers();
    const field = screen.getByTestId('catalog-search');
    const pause = (ms: number) =>
      act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
      });
    await fireEvent.changeText(field, 'd');
    await pause(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await fireEvent.changeText(field, 'du');
    await pause(200);
    await fireEvent.changeText(field, 'dunk ');
    await pause(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await pause(150);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(queryOf(1).get('q')).toBe('dunk');
  });

  it('removes one filter by its chip and all of them at once', async () => {
    useCatalogStore.setState({ filter: { ...EMPTY_FILTER, brands: ['Nike'], sizes: [43], minAiScore: 8 } });
    await renderLoaded(listingPage([listingCard(1)]));
    fetchMock.mockImplementation(() => Promise.resolve(json(200, listingPage([listingCard(2)]))));
    await fireEvent.press(screen.getByRole('button', { name: 'Zrušit filtr EU 43' }));
    await waitFor(() => {
      expect(queryOf(1).toString()).toBe('brand=Nike&minAiScore=8&sort=newest');
    });
    await fireEvent.press(screen.getByTestId('chips-clear'));
    await waitFor(() => {
      expect(queryOf(2).toString()).toBe('sort=newest');
    });
    expect(screen.queryByTestId('filter-chips')).toBeNull();
  });

  it('counts the filters in effect on the button to C2', async () => {
    await renderLoaded(listingPage([listingCard(1)]));
    expect(screen.queryByTestId('catalog-filter-count')).toBeNull();
    await act(() => {
      useCatalogStore.setState({ filter: { ...EMPTY_FILTER, brands: ['Nike'], sizes: [43, 44] } });
    });
    expect(screen.getByRole('button', { name: 'Filtr, 3 aktivní' })).toBeOnTheScreen();
    expect(screen.getByTestId('catalog-filter-count')).toHaveTextContent('3');
    await fireEvent.press(screen.getByTestId('catalog-filter'));
    expect(mockRouter.push).toHaveBeenCalledWith('/filter');
    await fireEvent.press(screen.getByRole('button', { name: 'Uložené filtry' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/saved-filters');
  });

  it('sorts by the choice in C3', async () => {
    await renderLoaded(listingPage([listingCard(1)]));
    expect(screen.getByTestId('catalog-sort')).toHaveTextContent('Řadit: Nejnovější');
    await fireEvent.press(screen.getByTestId('catalog-sort'));
    expect(mockRouter.push).toHaveBeenCalledWith('/sort');
  });

  it('C3 offers four orders, applies one at once and closes', async () => {
    await renderWithProviders(<SortSheet />);
    expect(screen.getAllByRole('radio').map((row) => row.props.accessibilityLabel as string)).toEqual([
      'Nejnovější',
      'Nejlevnější',
      'Nejdražší',
      'Nejvyšší AI známka',
    ]);
    expect(screen.getByTestId('sort-newest')).toBeChecked();
    await fireEvent.press(screen.getByTestId('sort-ai_desc'));
    expect(useCatalogStore.getState().sort).toBe('ai_desc');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});

describe('C1 Katalog: pages', () => {
  const first = listingPage([listingCard(1), listingCard(2)], { nextCursor: 'cursor-2', total: 3 });

  const reachEnd = () =>
    fireEvent.scroll(screen.getByTestId('catalog-list'), {
      nativeEvent: {
        contentOffset: { x: 0, y: 5000 },
        contentSize: { width: 400, height: 5900 },
        layoutMeasurement: { width: 400, height: 900 },
      },
    });

  it('appends the next page, keeps the total and stops at the last one', async () => {
    await renderLoaded(first, listingPage([listingCard(2), listingCard(3)], { total: null }));
    await waitFor(() => {
      expect(screen.getByTestId(`listing-${listingCard(3).id}`)).toBeOnTheScreen();
    });
    expect(queryOf(1).get('cursor')).toBe('cursor-2');
    expect(screen.getAllByTestId(/^listing-/)).toHaveLength(3);
    expect(screen.getByTestId('catalog-total')).toHaveTextContent('3 páry');
    await reachEnd();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the loaded pairs when the next page fails, and loads it on request only', async () => {
    fetchMock.mockResolvedValueOnce(json(200, first)).mockResolvedValueOnce(apiError(500, 'internal_error'));
    await renderWithProviders(<CatalogScreen />);
    await waitFor(() => {
      expect(screen.getByText('Další položky se nepodařilo načíst')).toBeOnTheScreen();
    });
    await reachEnd();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getAllByTestId(/^listing-/)).toHaveLength(2);
    fetchMock.mockResolvedValueOnce(json(200, listingPage([listingCard(3)], { total: null })));
    await fireEvent.press(screen.getByRole('button', { name: 'Zkusit znovu' }));
    await waitFor(() => {
      expect(screen.getAllByTestId(/^listing-/)).toHaveLength(3);
    });
  });
});
