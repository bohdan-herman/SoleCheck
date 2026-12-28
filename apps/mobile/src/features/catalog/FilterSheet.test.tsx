import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Facets, Product } from '@solecheck/contracts';
import { spokenSize } from '@solecheck/domain';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Network from 'expo-network';
import { Alert } from 'react-native';
import { useCatalogStore } from '../../state/catalog';
import { usePreferences } from '../../state/preferences';
import { MAX_SAVED_FILTERS, useSavedFilters } from '../../state/saved-filters';
import { apiError, installFetch, json, type FetchMock } from '../../test/api';
import { listingPage } from '../../test/listings';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { EMPTY_FILTER, type CatalogFilter } from './filter';
import { FilterSheet } from './FilterSheet';
import { offeredSizes } from './FilterSections';
import { SavedFiltersSheet } from './SavedFiltersSheet';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const FACETS: Facets = {
  brands: ['Nike', 'Jordan', 'adidas', 'New Balance', 'Asics', 'Puma', 'Vans', 'Hoka'].map(
    (brand, index) => ({
      brand,
      count: 40 - index,
    }),
  ),
  colors: [{ color: 'black', count: 3 }],
  price: { min: 1450, max: 8990 },
  sizesEu: [42, 42.5, 43],
  releaseYears: { min: 2019, max: 2022 },
  totalActive: 128,
};
const DUNK: Product = {
  id: '0193f0a0-0000-7000-8000-00000000000a',
  brand: 'Nike',
  model: 'Dunk Low',
  colorway: 'Panda',
  primaryColor: 'black',
  category: 'lifestyle',
  gender: 'men',
  sku: 'DD1391-100',
  releaseDate: null,
  imageUrl: null,
  isArchived: false,
};

let fetchMock: FetchMock;
let total: number | null;
let facets: () => Response;
const network = jest.spyOn(Network, 'useNetworkState');
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

const requests = (path: string) =>
  fetchMock.mock.calls
    .map(([input]) => new URL(input as string))
    .filter((url) => url.pathname === `/api/v1${path}`)
    .map((url) => url.searchParams.toString());
const filter = () => useCatalogStore.getState().filter;

beforeEach(async () => {
  mockRouter = createMockRouter();
  alert.mockClear();
  network.mockReturnValue({ isConnected: true, isInternetReachable: true });
  await AsyncStorage.clear();
  useSavedFilters.setState({ filters: null });
  usePreferences.setState(usePreferences.getInitialState(), true);
  useCatalogStore.setState({ searchText: '', q: '', filter: EMPTY_FILTER, sort: 'newest' });
  total = 128;
  facets = () => json(200, FACETS);
  fetchMock = installFetch();
  fetchMock.mockImplementation((input) => {
    const { pathname } = new URL(input as string);
    if (pathname.endsWith('/facets')) return Promise.resolve(facets());
    if (pathname.endsWith('/products'))
      return Promise.resolve(json(200, { items: [DUNK], nextCursor: null }));
    return Promise.resolve(
      total === null ? apiError(500, 'internal_error') : json(200, listingPage([], { total })),
    );
  });
});
afterEach(() => {
  fetchMock.mockReset();
});

async function renderSheet(initial: Partial<CatalogFilter> = {}) {
  useCatalogStore.setState({ filter: { ...EMPTY_FILTER, ...initial } });
  await renderWithProviders(<FilterSheet />);
  await waitFor(() => {
    expect(screen.getByTestId('filter-sections')).toBeOnTheScreen();
  });
}
const showButton = () => screen.getByTestId('filter-show');
const tap = (role: 'checkbox' | 'radio' | 'button', name: string) =>
  fireEvent.press(screen.getByRole(role, { name }));

describe('C2 Filtr', () => {
  it('offers sizes in the system of U10, but never changes the system of chosen ones', async () => {
    usePreferences.setState({ sizeSystem: 'UK' });
    await renderSheet();
    expect(screen.getByRole('radio', { name: 'UK' })).toBeChecked();
    await screen.unmount();
    await renderSheet({ sizeSystem: 'US', sizes: [9.5] });
    expect(screen.getByRole('radio', { name: 'US' })).toBeChecked();
  });

  it('lists the ten sections in the order of the design, without a sale type', async () => {
    await renderSheet();
    expect(screen.getAllByRole('header').map((header) => header.children[0])).toEqual([
      'Filtr',
      'Značka',
      'Model',
      'Velikost',
      'Cena',
      'Stav',
      'AI známka stavu',
      'Barva',
      'Kategorie',
      'Pohlaví',
      'Rok vydání',
    ]);
  });

  it('changes the catalogue only on «Zobrazit», with a live total before it', async () => {
    useCatalogStore.setState({ q: 'dunk' });
    await renderSheet();
    await waitFor(() => {
      expect(showButton()).toHaveTextContent('Zobrazit 128 párů');
    });
    total = 3;
    await tap('checkbox', 'Nike');
    await tap('checkbox', 'EU 42 a půl');
    await tap('radio', 'Nošené');
    await tap('checkbox', 'Černá');
    await tap('checkbox', 'Běh');
    await tap('checkbox', 'Dámské');
    expect(showButton()).toHaveTextContent('Zobrazit…');
    expect(filter()).toEqual(EMPTY_FILTER);
    await waitFor(() => {
      expect(showButton()).toHaveTextContent('Zobrazit 3 páry');
    });
    // One request for the first draft and one for all six taps together.
    expect(requests('/listings')).toEqual([
      'q=dunk&sort=newest&limit=1',
      'q=dunk&brand=Nike&size=42.5&sizeSystem=EU&condition=used&color=black&category=running&gender=women&sort=newest&limit=1',
    ]);
    await fireEvent.press(showButton());
    expect(filter()).toMatchObject({ brands: ['Nike'], sizes: [42.5], condition: 'used' });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('closes without applying', async () => {
    await renderSheet({ brands: ['Nike'] });
    await tap('checkbox', 'Jordan');
    await fireEvent.press(screen.getByTestId('filter-close'));
    expect(filter().brands).toEqual(['Nike']);
    expect(alert).not.toHaveBeenCalled();
  });

  it('cannot show an empty result, but still shows results it could not count', async () => {
    total = 0;
    await renderSheet({ brands: ['Nike'] });
    await waitFor(() => {
      expect(showButton()).toHaveTextContent('Žádné páry neodpovídají');
    });
    expect(showButton()).toBeDisabled();
    expect(screen.getByText('Zkuste zmírnit filtr')).toBeOnTheScreen();
    total = null;
    await tap('checkbox', 'Jordan');
    await waitFor(() => {
      expect(showButton()).toHaveTextContent('Zobrazit výsledky');
    });
    expect(showButton()).toBeEnabled();
  });

  it('offers US and UK sizes for any brands and drops the chosen ones with the system (D23)', async () => {
    await renderSheet({ sizes: [43] });
    await tap('radio', 'US');
    expect(screen.getByText(/US a UK velikosti se mezi značkami liší/)).toBeOnTheScreen();
    const [size] = offeredSizes(FACETS.sizesEu, 'US', []);
    expect(size).toBeDefined();
    await tap('checkbox', spokenSize('US', size ?? 0));
    await fireEvent.press(showButton());
    expect(filter()).toMatchObject({ sizeSystem: 'US', sizes: [size] });
  });

  it('keeps a chosen size nobody sells any more, so that it can be taken back', async () => {
    await renderSheet({ sizes: [50] });
    await tap('checkbox', 'EU 50, nedostupné');
    expect(screen.queryByRole('checkbox', { name: 'EU 50, nedostupné' })).toBeNull();
  });

  it('swaps prices typed the wrong way round when the field is left', async () => {
    await renderSheet();
    await fireEvent.changeText(screen.getByTestId('price-from'), '6000');
    await fireEvent.changeText(screen.getByTestId('price-to'), '2 000');
    await fireEvent(screen.getByTestId('price-to'), 'blur');
    expect(screen.getByTestId('price-from').props.value).toBe('2000');
    expect(screen.getByTestId('price-to').props.value).toBe('6000');
    await fireEvent(screen.getByTestId('slider-price-low'), 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });
    await fireEvent(screen.getByTestId('slider-price-low'), 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });
    // 1 400 is the lowest price offered: the handle at the end means no limit.
    expect(screen.getByTestId('price-from').props.value).toBe('');
  });

  it('treats AI score 1 as any', async () => {
    await renderSheet({ minAiScore: 2 });
    const move = (actionName: string) =>
      fireEvent(screen.getByTestId('slider-ai'), 'accessibilityAction', { nativeEvent: { actionName } });
    expect(screen.getByText('min. 2 / 10')).toBeOnTheScreen();
    await move('decrement');
    expect(screen.getByText('Libovolná')).toBeOnTheScreen();
    await fireEvent.press(showButton());
    expect(filter().minAiScore).toBeNull();
  });

  it('finds the other brands and models on a second screen of the sheet', async () => {
    await renderSheet();
    expect(screen.getByTestId('open-models')).toBeDisabled();
    expect(screen.getByText('Nejdřív vyberte značku.')).toBeOnTheScreen();
    expect(screen.getByTestId('brands-more')).toHaveTextContent('+ 2');
    await fireEvent.press(screen.getByTestId('brands-more'));
    await fireEvent.changeText(screen.getByTestId('picker-search'), 'ho');
    expect(screen.queryByTestId('brand-Nike')).toBeNull();
    await tap('checkbox', 'Hoka, 33');
    await fireEvent.changeText(screen.getByTestId('picker-search'), '');
    await tap('checkbox', 'Nike, 40');
    await fireEvent.press(screen.getByTestId('picker-back'));

    await fireEvent.press(screen.getByTestId('open-models'));
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: 'Dunk Low Panda, SKU DD1391-100' })).toBeOnTheScreen();
    });
    expect(requests('/products')).toEqual(['brand=Hoka&brand=Nike&sort=popular']);
    await tap('checkbox', 'Dunk Low Panda, SKU DD1391-100');
    await fireEvent.press(screen.getByTestId('picker-back'));
    expect(screen.getByRole('button', { name: 'Zrušit filtr Dunk Low Panda' })).toBeOnTheScreen();
    await fireEvent.press(showButton());
    expect(filter()).toMatchObject({
      brands: ['Hoka', 'Nike'],
      models: [{ id: DUNK.id, brand: 'Nike', label: 'Dunk Low Panda' }],
    });
  });

  it('offers only years that keep the range in order', async () => {
    await renderSheet({ releaseYearMin: 2021 });
    await fireEvent.press(screen.getByTestId('open-yearMax'));
    expect(screen.getAllByRole('radio').map((row) => row.props.accessibilityLabel as string)).toEqual([
      'Libovolný',
      '2022',
      '2021',
    ]);
    await tap('radio', '2022');
    expect(screen.getByText('2021 – 2022')).toBeOnTheScreen();
  });

  it('clears the draft and takes it back from the toast', async () => {
    await renderSheet({ brands: ['Nike'], sizes: [43] });
    await fireEvent.press(screen.getByTestId('filter-clear'));
    expect(screen.getByRole('checkbox', { name: 'Nike' })).not.toBeChecked();
    expect(screen.getByTestId('filter-save')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('toast-action'));
    expect(screen.getByRole('checkbox', { name: 'Nike' })).toBeChecked();
    expect(filter().brands).toEqual(['Nike']);
  });

  it('shows a failed load with a retry', async () => {
    facets = () => apiError(500, 'internal_error');
    await renderWithProviders(<FilterSheet />);
    await waitFor(() => {
      expect(screen.getByTestId('filter-error')).toBeOnTheScreen();
    });
    facets = () => json(200, FACETS);
    await tap('button', 'Zkusit znovu');
    await waitFor(() => {
      expect(screen.getByTestId('filter-sections')).toBeOnTheScreen();
    });
  });

  it('says when the filter comes if there is no network and nothing stored', async () => {
    network.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await renderWithProviders(<FilterSheet />);
    expect(screen.getByText('Filtr se načte, až budete online.')).toBeOnTheScreen();
  });
});

describe('C2 «Uložit» and C4 Uložené filtry', () => {
  it('saves the draft, notices a copy and keeps the sheet open', async () => {
    await renderSheet({ brands: ['Nike'], sizes: [43], priceMax: 6000 });
    await fireEvent.press(screen.getByTestId('filter-save'));
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Filtr uložen');
    });
    await fireEvent.press(screen.getByTestId('filter-save'));
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Tento filtr už máte uložený');
    });
    expect(useSavedFilters.getState().filters).toHaveLength(1);
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('refuses the eleventh and leads to the saved ones', async () => {
    for (let n = 1; n <= MAX_SAVED_FILTERS; n += 1) {
      await useSavedFilters.getState().save({ ...EMPTY_FILTER, priceMax: n * 1000 });
    }
    await renderSheet({ brands: ['Nike'] });
    await fireEvent.press(screen.getByTestId('filter-save'));
    await waitFor(() => {
      expect(alert).toHaveBeenCalledWith(
        'Máte 10 uložených filtrů',
        'Smažte některý starší.',
        expect.anything(),
      );
    });
    expect(useSavedFilters.getState().filters).toHaveLength(MAX_SAVED_FILTERS);
    await act(() => {
      alert.mock.calls[0]?.[2]?.find((button) => button.text === 'Zobrazit uložené')?.onPress?.();
    });
    expect(mockRouter.push).toHaveBeenCalledWith('/saved-filters');
  });

  it('applies a saved filter in place of the current one and drops the search', async () => {
    const saved: CatalogFilter = { ...EMPTY_FILTER, brands: ['Nike', 'Jordan'], sizes: [43] };
    await useSavedFilters.getState().save(saved);
    const id = useSavedFilters.getState().filters?.[0]?.id ?? '';
    useSavedFilters.setState({ filters: null });
    useCatalogStore.setState({ searchText: 'dunk', q: 'dunk', filter: { ...EMPTY_FILTER, minAiScore: 8 } });
    await renderWithProviders(<SavedFiltersSheet />);
    await waitFor(() => {
      expect(screen.getByTestId(`saved-${id}`)).toHaveTextContent(
        /^Nike, Jordan · EU 43Uloženo \d+\. \d+\.$/,
      );
    });
    await fireEvent.press(screen.getByTestId(`saved-${id}`));
    expect(useCatalogStore.getState()).toMatchObject({ filter: saved, q: '', searchText: '' });
    expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1);
  });

  it('deletes only after a question', async () => {
    await useSavedFilters.getState().save({ ...EMPTY_FILTER, brands: ['Nike'] });
    await renderWithProviders(<SavedFiltersSheet />);
    await tap('button', 'Smazat filtr Nike');
    expect(alert).toHaveBeenCalledWith('Smazat uložený filtr?', 'Tuto akci nelze vrátit.', expect.anything());
    expect(useSavedFilters.getState().filters).toHaveLength(1);
    await act(async () => {
      alert.mock.calls[0]?.[2]?.find((button) => button.text === 'Smazat')?.onPress?.();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByText('Žádné uložené filtry')).toBeOnTheScreen();
    });
  });
});
