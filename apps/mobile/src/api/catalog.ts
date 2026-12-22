import { ListingPage } from '@solecheck/contracts';
import { requestJson } from './client';

/** Public catalogue operations of docs/api.yaml; none of them needs the session. */
export function fetchListings(params: string, cursor: string | null): Promise<ListingPage> {
  const page = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
  return requestJson(`/listings?${params}${page}`, ListingPage);
}
