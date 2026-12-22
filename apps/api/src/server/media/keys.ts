import { z } from 'zod';
import { API_BASE_PATH } from '../http/paths.ts';

/** Absolute URL of an R2 object behind `GET /media/{key}` (api.yaml: the key is URL-encoded whole). */
export function mediaUrl(publicApiUrl: string, key: string): string {
  return `${publicApiUrl}${API_BASE_PATH}/media/${encodeURIComponent(key)}`;
}

const CONTENT_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/** api.yaml `getMedia`: `<kind>/<id of the owning row>/<id of the file>[_t].<ext>` (architecture.md § 12). */
const KEY_PATTERN = /^(listings|chat|products)\/([0-9a-f-]{36})\/([0-9a-f-]{36})(?:_t)?\.(jpg|png|webp)$/;

const KeyParts = z.tuple([
  z.string(),
  z.enum(['listings', 'chat', 'products']),
  z.uuid(),
  z.uuid(),
  z.enum(['jpg', 'png', 'webp']),
]);

export type MediaKey = {
  key: string;
  kind: 'listings' | 'chat' | 'products';
  ownerId: string;
  contentType: (typeof CONTENT_TYPES)[keyof typeof CONTENT_TYPES];
};

/** Null for anything outside the pattern: no other object of the bucket can be asked for. */
export function parseMediaKey(key: string): MediaKey | null {
  const parts = KeyParts.safeParse([...(KEY_PATTERN.exec(key) ?? [])]);
  if (!parts.success) return null;
  const [, kind, ownerId, , extension] = parts.data;
  return { key, kind, ownerId, contentType: CONTENT_TYPES[extension] };
}
