import { ApiError, NetworkError } from '../api/client';
import type { PreparedPhoto } from './compress';

/** A photo on a slow connection takes its time. */
export const UPLOAD_TIMEOUT_MS = 60_000;

/** Pauses before the second and the third try. */
const RETRY_DELAYS_MS = [1_000, 3_000] as const;

function toBytes(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/**
 * A file for Expo's fetch: it takes any object with `bytes()`. React Native's
 * own `{ uri }` parts are refused by it, and its Blob cannot be made of bytes.
 */
function jpegPart(name: string, base64: string): Blob {
  const part = { name, type: 'image/jpeg', bytes: () => Promise.resolve(toBytes(base64)) };
  return part as unknown as Blob;
}

export function photoForm({ full, thumb }: PreparedPhoto): FormData {
  const form = new FormData();
  form.append('full', jpegPart('full.jpg', full));
  form.append('thumb', jpegPart('thumb.jpg', thumb));
  return form;
}

/** A message and a model of the catalogue carry one file; there is no small copy. */
export function singlePhotoForm({ full }: Pick<PreparedPhoto, 'full'>): FormData {
  const form = new FormData();
  form.append('full', jpegPart('full.jpg', full));
  return form;
}

/** Worth trying again by itself: no answer, or the server's own trouble. */
function isTransient(error: unknown): boolean {
  return error instanceof NetworkError || (error instanceof ApiError && error.status >= 500);
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** Sending the same photo again only replaces it, so a lost answer does no harm. */
export async function withRetry<T>(send: () => Promise<T>): Promise<T> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await send();
    } catch (error) {
      if (!isTransient(error)) throw error;
      await pause(delay);
    }
  }
  return send();
}
