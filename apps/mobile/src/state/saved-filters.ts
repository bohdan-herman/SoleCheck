import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { z } from 'zod';
import { create } from 'zustand';
import { CatalogFilterSchema, sameFilter, type CatalogFilter } from '../features/catalog/filter';

/** decisions.md D2-11: on this device only, at most ten. */
export const MAX_SAVED_FILTERS = 10;
const STORAGE_KEY = 'saved-filters.v1';

const SavedFilterSchema = z.object({ id: z.uuid(), savedAt: z.iso.datetime(), filter: CatalogFilterSchema });
export type SavedFilter = z.infer<typeof SavedFilterSchema>;

/** What the device holds; an entry this version cannot read is left out rather than losing the rest. */
async function read(): Promise<SavedFilter[]> {
  const stored = await AsyncStorage.getItem(STORAGE_KEY);
  if (stored === null) return [];
  let json: unknown;
  try {
    json = JSON.parse(stored);
  } catch {
    // A write cut off half-way: nothing in it can be recovered.
    return [];
  }
  return (Array.isArray(json) ? json : []).flatMap((entry) => {
    const parsed = SavedFilterSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

export type SaveResult = 'saved' | 'duplicate' | 'full';

type SavedFiltersState = {
  /** Newest first; null until read from the device. */
  filters: SavedFilter[] | null;
  load: () => Promise<SavedFilter[]>;
  /** Rejects when the device cannot store it; nothing changes then. */
  save: (filter: CatalogFilter) => Promise<SaveResult>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
};

/** Saved filters of C4 (architecture.md § 4.2: zustand + AsyncStorage). */
export const useSavedFilters = create<SavedFiltersState>()((set, get) => {
  const store = async (filters: SavedFilter[]) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
    set({ filters });
  };
  return {
    filters: null,
    load: async () => {
      const filters = get().filters ?? (await read());
      set({ filters });
      return filters;
    },
    save: async (filter) => {
      const filters = await get().load();
      if (filters.some((saved) => sameFilter(saved.filter, filter))) return 'duplicate';
      if (filters.length >= MAX_SAVED_FILTERS) return 'full';
      await store([{ id: randomUUID(), savedAt: new Date().toISOString(), filter }, ...filters]);
      return 'saved';
    },
    remove: async (id) => {
      const filters = await get().load();
      await store(filters.filter((saved) => saved.id !== id));
    },
    clear: async () => {
      set({ filters: [] });
      await AsyncStorage.removeItem(STORAGE_KEY);
    },
  };
});
