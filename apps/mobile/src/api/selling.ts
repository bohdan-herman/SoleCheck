import {
  AiCheck,
  AiCheckList,
  ListingDetail,
  ListingPhoto,
  MyListingsPage,
  type ListingPatch,
  type ListingStatus,
  type PhotoAngle,
} from '@solecheck/contracts';
import { requestJson, requestNoContent } from './client';

/** Selling operations of docs/api.yaml; every one of them is the seller's own. */
const path = (id: string) => `/listings/${encodeURIComponent(id)}`;

/** Two photos on a slow mobile connection need longer than a JSON request. */
const UPLOAD_TIMEOUT_MS = 60_000;

export function fetchMyListings(
  token: string,
  statuses: readonly ListingStatus[],
  cursor: string | null,
): Promise<MyListingsPage> {
  const params = new URLSearchParams();
  for (const status of statuses) params.append('status', status);
  if (cursor !== null) params.append('cursor', cursor);
  return requestJson(`/me/listings?${params.toString()}`, MyListingsPage, { token });
}

export function createListing(token: string, productId: string): Promise<ListingDetail> {
  return requestJson('/listings', ListingDetail, { method: 'POST', token, body: { productId } });
}

/** `version` is what the seller was looking at; somebody else's change since then is a `version_conflict`. */
export function updateListing(
  token: string,
  { id, version }: Pick<ListingDetail, 'id' | 'version'>,
  patch: ListingPatch,
): Promise<ListingDetail> {
  return requestJson(path(id), ListingDetail, {
    method: 'PATCH',
    token,
    body: patch,
    headers: { 'if-match': String(version) },
  });
}

export function deleteListing(token: string, id: string): Promise<void> {
  return requestNoContent(path(id), { method: 'DELETE', token });
}

export function submitListing(token: string, id: string): Promise<AiCheck> {
  return requestJson(`${path(id)}/submit`, AiCheck, { method: 'POST', token });
}

/** Every check of the listing, newest first. */
export async function fetchAiChecks(token: string, id: string): Promise<AiCheck[]> {
  return (await requestJson(`${path(id)}/ai-checks`, AiCheckList, { token })).items;
}

export type ListingMove = 'unsubmit' | 'withdraw' | 'reopen';

export function moveListing(token: string, id: string, move: ListingMove): Promise<ListingDetail> {
  return requestJson(`${path(id)}/${move}`, ListingDetail, { method: 'POST', token });
}

export function uploadListingPhoto(
  token: string,
  id: string,
  angle: PhotoAngle,
  form: FormData,
): Promise<ListingPhoto> {
  return requestJson(`${path(id)}/photos/${angle}`, ListingPhoto, {
    method: 'PUT',
    token,
    body: form,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
}

export function deleteListingPhoto(token: string, id: string, angle: PhotoAngle): Promise<void> {
  return requestNoContent(`${path(id)}/photos/${angle}`, { method: 'DELETE', token });
}
