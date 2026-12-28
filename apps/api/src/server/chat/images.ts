import { parseMediaKey } from '../media/keys.ts';
import { ORPHAN_AFTER_MS } from '../media/storage.ts';
import { putPhoto, type PhotoVariant } from '../media/upload.ts';
import { ApiError } from '../security/errors.ts';

/** An hour before Cron may delete it, so a message never points to a photo that is just being deleted. */
export const SENDABLE_MS = ORPHAN_AFTER_MS - 60 * 60_000;

/** Kept with the object: until a photo is sent there is no row that would know whose it is. */
const UPLOADED_BY = 'uploadedBy';

/** Stores a photo for a message yet to be written and returns its key. */
export async function saveChatImage(
  bucket: R2Bucket,
  conversationId: string,
  userId: string,
  image: PhotoVariant,
): Promise<string> {
  const key = `chat/${conversationId}/${crypto.randomUUID()}.jpg`;
  await putPhoto(bucket, key, image, { [UPLOADED_BY]: userId });
  return key;
}

export async function isOwnUpload(bucket: R2Bucket, key: string, userId: string): Promise<boolean> {
  return (await bucket.head(key))?.customMetadata?.[UPLOADED_BY] === userId;
}

/**
 * 400 unless the key is a photo the sender has uploaded into this very
 * conversation. One answer for every reason: whether a guessed key exists
 * somewhere else is not theirs to know.
 */
export async function assertOwnUpload(
  bucket: R2Bucket,
  key: string,
  conversationId: string,
  userId: string,
  now = Date.now(),
): Promise<void> {
  const parsed = parseMediaKey(key);
  const isHere = parsed?.kind === 'chat' && parsed.ownerId === conversationId;
  const object = isHere ? await bucket.head(key) : null;
  const isSendable =
    object?.customMetadata?.[UPLOADED_BY] === userId && now - object.uploaded.getTime() < SENDABLE_MS;
  if (!isSendable) {
    throw new ApiError(400, 'validation_failed', undefined, {
      issues: [{ path: 'imageKey', message: 'not a photo uploaded into this conversation' }],
    });
  }
}
