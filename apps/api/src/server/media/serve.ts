import type { MediaKey } from './keys.ts';

/** Keys never get new content, so a public photo may be kept for good (architecture.md § 12). */
export const PUBLIC_MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const PRIVATE_MEDIA_CACHE_CONTROL = 'private, no-store';

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 of the content (api.yaml), or R2's own ETag when the upload stored no checksum. */
function etagOf(object: R2Object): string {
  const { sha256 } = object.checksums;
  return sha256 ? `"${toHex(sha256)}"` : object.httpEtag;
}

/** If-None-Match compares weakly (RFC 9110 § 13.1.2). */
function matches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (ifNoneMatch === undefined) return false;
  return ifNoneMatch
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === '*' || tag === etag);
}

/** The object as a response, 304 when the client has it, or null when R2 holds nothing under the key. */
export async function serveMedia(
  bucket: R2Bucket,
  { key, contentType }: MediaKey,
  isPublic: boolean,
  ifNoneMatch: string | undefined,
): Promise<Response | null> {
  const object = await bucket.get(key);
  if (!object) return null;
  const etag = etagOf(object);
  const headers = new Headers({
    'Cache-Control': isPublic ? PUBLIC_MEDIA_CACHE_CONTROL : PRIVATE_MEDIA_CACHE_CONTROL,
    ETag: etag,
  });
  if (matches(ifNoneMatch, etag)) {
    await object.body.cancel();
    return new Response(null, { status: 304, headers });
  }
  // The type comes from our key, never from what an uploader claimed.
  headers.set('Content-Type', contentType);
  headers.set('Content-Length', String(object.size));
  return new Response(object.body, { headers });
}
