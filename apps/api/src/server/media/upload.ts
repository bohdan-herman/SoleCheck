import { bodyLimit } from 'hono/body-limit';
import { ApiError, errorResponse } from '../security/errors.ts';
import { cleanJpeg, type CleanJpeg } from './jpeg.ts';

/** The whole multipart request (architecture.md § 12), checked before its body is read. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const photoBodyLimit = bodyLimit({
  maxSize: MAX_UPLOAD_BYTES,
  onError: (c) => errorResponse(c, 413, 'payload_too_large'),
});

type VariantLimits = { maxBytes: number; maxSide: number };

/** api.yaml `uploadListingPhoto`; the app sends exactly these two. */
const LIMITS = {
  full: { maxBytes: 2 * 1024 * 1024, maxSide: 1600 },
  thumb: { maxBytes: 300 * 1024, maxSide: 480 },
} as const satisfies Record<string, VariantLimits>;

export type PhotoVariant = CleanJpeg & { sha256: string };
export type PhotoUpload = { full: PhotoVariant; thumb: PhotoVariant };

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function readVariant(part: File | string | null, limits: VariantLimits): Promise<PhotoVariant> {
  if (!(part instanceof File)) throw new ApiError(415, 'unsupported_media_type');
  if (part.size > limits.maxBytes) throw new ApiError(413, 'payload_too_large');
  // The declared type is the client's word; only the bytes decide.
  const jpeg = cleanJpeg(new Uint8Array(await part.arrayBuffer()));
  if (!jpeg) throw new ApiError(415, 'unsupported_media_type');
  if (Math.max(jpeg.width, jpeg.height) > limits.maxSide) throw new ApiError(413, 'payload_too_large');
  return { ...jpeg, sha256: await sha256Hex(jpeg.bytes) };
}

async function readForm(request: Request): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw new ApiError(415, 'unsupported_media_type');
  }
}

/** The only file of a photo for a chat message or of a model (api.yaml `uploadChatImage`, `adminUploadProductImage`). */
export async function readSinglePhoto(request: Request): Promise<PhotoVariant> {
  return readVariant((await readForm(request)).get('full'), LIMITS.full);
}

/** `full` and `thumb` of one photo, checked and without metadata. */
export async function readPhotoUpload(request: Request): Promise<PhotoUpload> {
  const form = await readForm(request);
  return {
    full: await readVariant(form.get('full'), LIMITS.full),
    thumb: await readVariant(form.get('thumb'), LIMITS.thumb),
  };
}

/** Stores one variant; R2 refuses it if the bytes do not match the checksum, which later is the ETag. */
export async function putPhoto(
  bucket: R2Bucket,
  key: string,
  { bytes, sha256 }: PhotoVariant,
  customMetadata: Record<string, string> = {},
): Promise<void> {
  await bucket.put(key, bytes, { sha256, httpMetadata: { contentType: 'image/jpeg' }, customMetadata });
}
