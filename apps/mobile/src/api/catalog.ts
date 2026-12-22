import { Facets, ListingDetail, ListingPage, ProductPage, PublicConfig } from '@solecheck/contracts';
import { requestJson } from './client';

/** Catalogue operations of docs/api.yaml. Only the detail looks at the session: owners see more. */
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

export function fetchListing(id: string, token: string | null): Promise<ListingDetail> {
  return requestJson(`/listings/${encodeURIComponent(id)}`, ListingDetail, { token });
}

export function fetchConfig(): Promise<PublicConfig> {
  return requestJson('/config', PublicConfig);
}
