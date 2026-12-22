import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EMPTY_FILTER, type CatalogFilter } from '../features/catalog/filter';
import { MAX_SAVED_FILTERS, useSavedFilters } from './saved-filters';

const store = () => useSavedFilters.getState();
const priced = (priceMax: number): CatalogFilter => ({ ...EMPTY_FILTER, priceMax });
/** The app after a restart: memory is gone, the device's storage is not. */
const restart = () => {
  useSavedFilters.setState({ filters: null });
};

beforeEach(async () => {
  await AsyncStorage.clear();
  restart();
});

describe('saved filters (D2-11)', () => {
  it('come back after a restart as they were, newest first', async () => {
    const full: CatalogFilter = {
      ...EMPTY_FILTER,
      brands: ['Nike'],
      models: [{ id: '0193f0a0-0000-7000-8000-00000000000a', brand: 'Nike', label: 'Dunk Low Panda' }],
      sizeSystem: 'US',
      sizes: [9.5],
      minAiScore: 8,
      colors: ['multi'],
    };
    await store().save(priced(1000));
    await store().save(full);
    restart();
    expect((await store().load()).map((saved) => saved.filter)).toEqual([full, priced(1000)]);
  });

  it('are ten at most, and never twice the same', async () => {
    for (let n = 1; n <= MAX_SAVED_FILTERS; n += 1) {
      expect(await store().save(priced(n * 1000))).toBe('saved');
    }
    expect(await store().save(priced(99_000))).toBe('full');
    expect(await store().save(priced(1000))).toBe('duplicate');
    expect(store().filters).toHaveLength(MAX_SAVED_FILTERS);
    const [newest] = store().filters ?? [];
    await store().remove(newest?.id ?? '');
    expect(await store().save(priced(99_000))).toBe('saved');
  });

  it('leave out what this version cannot read and keep the rest', async () => {
    await store().save(priced(1000));
    const stored: unknown = JSON.parse((await AsyncStorage.getItem('saved-filters.v1')) ?? '[]');
    await AsyncStorage.setItem(
      'saved-filters.v1',
      JSON.stringify([{ id: 'x', filter: { brands: 'Nike' } }, ...(stored as unknown[])]),
    );
    restart();
    expect((await store().load()).map((saved) => saved.filter)).toEqual([priced(1000)]);
    await AsyncStorage.setItem('saved-filters.v1', '[{"id":');
    restart();
    expect(await store().load()).toEqual([]);
  });

  it('do not pretend to be saved when the device refuses', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await expect(store().save(priced(1000))).rejects.toThrow('disk full');
    expect(store().filters).toEqual([]);
  });
});
