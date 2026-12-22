import { describe, expect, it } from '@jest/globals';
import { PrimaryColor, SEARCH_LISTINGS_LISTS, SearchListingsQuery } from '@solecheck/contracts';
import {
  EMPTY_FILTER,
  filterChips,
  filterName,
  MAX_FILTER_VALUES,
  normalisePrice,
  sameFilter,
  toggleValue,
  toSearchParams,
  type CatalogFilter,
} from './filter';

const DUNK = { id: '0193f0a0-0000-7000-8000-00000000000a', brand: 'Nike', label: 'Dunk Low Panda' };
const FULL: CatalogFilter = {
  brands: ['Nike', 'New Balance'],
  models: [DUNK],
  sizeSystem: 'US',
  sizes: [9, 9.5],
  priceMin: 1500,
  priceMax: 6000,
  condition: 'new',
  minAiScore: 8,
  colors: ['black'],
  categories: ['running'],
  genders: ['women'],
  releaseYearMin: 2020,
  releaseYearMax: 2024,
};

/** What the server's own schema makes of our URL. */
function parsedByServer(params: string) {
  const url = new URLSearchParams(params);
  const lists = new Set<string>(SEARCH_LISTINGS_LISTS);
  return SearchListingsQuery.parse(
    Object.fromEntries(
      [...new Set(url.keys())].map((key) => [key, lists.has(key) ? url.getAll(key) : url.get(key)]),
    ),
  );
}

describe('toSearchParams', () => {
  it('sends every section as the contract reads it, sizes in the chosen system (D23)', () => {
    expect(parsedByServer(toSearchParams({ q: 'dunk', filter: FULL, sort: 'price_asc' }))).toMatchObject({
      q: 'dunk',
      brand: ['Nike', 'New Balance'],
      productId: [DUNK.id],
      size: [9, 9.5],
      sizeSystem: 'US',
      priceMin: 1500,
      priceMax: 6000,
      condition: 'new',
      minAiScore: 8,
      color: ['black'],
      category: ['running'],
      gender: ['women'],
      releaseYearMin: 2020,
      releaseYearMax: 2024,
      sort: 'price_asc',
    });
  });

  it('sends nothing for sections without a choice', () => {
    expect(toSearchParams({ q: '', filter: EMPTY_FILTER, sort: 'newest' })).toBe('sort=newest');
    expect(toSearchParams({ q: '', filter: { ...EMPTY_FILTER, sizeSystem: 'UK' }, sort: 'newest' })).toBe(
      'sort=newest',
    );
  });

  it('treats all 13 colours as no colour filter', () => {
    const filter = { ...EMPTY_FILTER, colors: [...PrimaryColor.options] };
    expect(toSearchParams({ q: '', filter, sort: 'newest' })).toBe('sort=newest');
  });
});

describe('filterChips', () => {
  it('makes one chip per value in the order of the sections', () => {
    expect(filterChips(FULL).map((chip) => chip.label)).toEqual([
      'Nike',
      'New Balance',
      'Dunk Low Panda',
      'US 9',
      'US 9,5',
      '1\u00a0500 – 6\u00a0000\u00a0Kč',
      'Nové',
      'AI stav 8+',
      'Černá',
      'Běh',
      'Dámské',
      '2020 – 2024',
    ]);
    expect(filterChips(FULL).filter((chip) => chip.kind === 'ai')).toHaveLength(1);
    expect(filterChips(EMPTY_FILTER)).toEqual([]);
  });

  it('names one-sided ranges', () => {
    const labels = (filter: Partial<CatalogFilter>) =>
      filterChips({ ...EMPTY_FILTER, ...filter }).map((chip) => chip.label);
    expect(labels({ priceMin: 1500 })).toEqual(['od 1\u00a0500\u00a0Kč']);
    expect(labels({ priceMax: 6000, releaseYearMin: 2020 })).toEqual(['do 6\u00a0000\u00a0Kč', 'od 2020']);
    expect(labels({ releaseYearMax: 2024 })).toEqual(['do 2024']);
  });

  it('removes only its own value; a brand takes its models with it', () => {
    const without = (label: string) => filterChips(FULL).find((chip) => chip.label === label)?.without;
    expect(without('US 9')).toEqual({ ...FULL, sizes: [9.5] });
    expect(without('New Balance')).toEqual({ ...FULL, brands: ['Nike'] });
    expect(without('Nike')).toEqual({ ...FULL, brands: ['New Balance'], models: [] });
  });
});

describe('filterName (C4)', () => {
  it('joins the first three parts', () => {
    expect(filterName({ ...EMPTY_FILTER, brands: ['Nike', 'Jordan'], sizes: [43], priceMax: 6000 })).toBe(
      'Nike, Jordan · EU 43 · do 6\u00a0000\u00a0Kč',
    );
  });

  it('counts further values and further parts', () => {
    expect(filterName({ ...FULL, brands: ['Nike', 'Jordan', 'Vans', 'Puma'] })).toBe(
      'Nike, Jordan +2 · Dunk Low Panda · US 9, 9,5 a další',
    );
  });
});

describe('editing a filter', () => {
  it('stops at the number of values the API takes', () => {
    const full = Array.from({ length: MAX_FILTER_VALUES }, (_, index) => index);
    expect(toggleValue(full, 99)).toBeNull();
    expect(toggleValue(full, 0)).toHaveLength(MAX_FILTER_VALUES - 1);
    expect(toggleValue([1], 2)).toEqual([1, 2]);
  });

  it('puts prices in order and drops ends that limit nothing', () => {
    const bounds = { min: 500, max: 9000 };
    const prices = (priceMin: number | null, priceMax: number | null) => {
      const result = normalisePrice({ ...EMPTY_FILTER, priceMin, priceMax }, bounds);
      return [result.priceMin, result.priceMax];
    };
    expect(prices(6000, 1500)).toEqual([1500, 6000]);
    expect(prices(500, 9000)).toEqual([null, null]);
    expect(prices(100, 6000)).toEqual([null, 6000]);
    expect(prices(null, 1500)).toEqual([null, 1500]);
  });

  it('recognises the same choice tapped in another order', () => {
    expect(sameFilter({ ...FULL, sizes: [9.5, 9] }, FULL)).toBe(true);
    expect(sameFilter({ ...FULL, sizeSystem: 'UK' }, FULL)).toBe(false);
  });
});
