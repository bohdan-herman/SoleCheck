import { API_BASE_PATH } from '../http/paths.ts';

/** Absolute URL of an R2 object behind `GET /media/{key}` (api.yaml: the key is URL-encoded whole). */
export function mediaUrl(publicApiUrl: string, key: string): string {
  return `${publicApiUrl}${API_BASE_PATH}/media/${encodeURIComponent(key)}`;
}
