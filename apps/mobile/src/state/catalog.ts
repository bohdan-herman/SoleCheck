import type { ListingSort } from '@solecheck/contracts';
import { create } from 'zustand';
import { EMPTY_FILTER, type CatalogFilter } from '../features/catalog/filter';

/** api.yaml `q`: one letter is not a search. */
const MIN_SEARCH_LENGTH = 2;

/** What the Katalog tab shows. Lives until the app closes (design.md C3); saved filters are elsewhere. */
type CatalogState = {
  /** Text in the field, every keystroke. */
  searchText: string;
  /** The search in effect, committed after a pause in typing. */
  q: string;
  filter: CatalogFilter;
  sort: ListingSort;
  setSearchText: (text: string) => void;
  commitSearch: () => void;
  clearSearch: () => void;
  setFilter: (filter: CatalogFilter) => void;
  setSort: (sort: ListingSort) => void;
  /** C4: a saved filter replaces the current one and drops the search. */
  applySavedFilter: (filter: CatalogFilter) => void;
};

export const useCatalogStore = create<CatalogState>()((set) => ({
  searchText: '',
  q: '',
  filter: EMPTY_FILTER,
  sort: 'newest',
  setSearchText: (searchText) => {
    set({ searchText });
  },
  commitSearch: () => {
    set(({ searchText, q }) => {
      const text = searchText.trim();
      return { q: text.length === 0 || text.length >= MIN_SEARCH_LENGTH ? text : q };
    });
  },
  clearSearch: () => {
    set({ searchText: '', q: '' });
  },
  setFilter: (filter) => {
    set({ filter });
  },
  setSort: (sort) => {
    set({ sort });
  },
  applySavedFilter: (filter) => {
    set({ filter, searchText: '', q: '' });
  },
}));
