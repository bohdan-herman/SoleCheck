import { Facets, ListingPage, ProductPage } from '@solecheck/contracts';
import { requestJson } from './client';

/** Public catalogue operations of docs/api.yaml; none of them needs the session. */
export function fetchListings(params: string, cursor: string | null): Promise<ListingPage> {
  const page = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
  return requestJson(`/listings?${params}${page}`, ListingPage);
}

/** How many pairs a filter finds; the smallest page there is, for its `total`. */
export async function fetchTotal(params: string): Promise<number> {
  const page = await requestJson(`/listings?${params}&limit=1`, ListingPage);
  return page.total ?? 0;
}

export function fetchFacets(): Promise<Facets> {
  return requestJson('/catalog/facets', Facets);
}

/** Models of the chosen brands: the best offered first, or what matches the search. */
export function fetchModels(
  brands: readonly string[],
  q: string,
  cursor: string | null,
): Promise<ProductPage> {
  const params = new URLSearchParams();
  for (const brand of brands) params.append('brand', brand);
  if (q === '') params.append('sort', 'popular');
  else params.append('q', q);
  if (cursor !== null) params.append('cursor', cursor);
  return requestJson(`/products?${params.toString()}`, ProductPage);
}
