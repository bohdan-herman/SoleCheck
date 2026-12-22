import { PhotoAngle, type ListingPhoto } from '@solecheck/contracts';
import { toPhoto } from '../catalog/listing-detail.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withRequestContext, type RequestActor, type Tx } from '../db/request-context.ts';
import { log } from '../security/log.ts';
import { ApiError } from '../security/errors.ts';
import { removeObjects } from '../media/storage.ts';
import { putPhoto, type PhotoUpload } from '../media/upload.ts';
import { lockOwnListing } from './own-listing.ts';

type Slot = { sellerId: string; listingId: string; angle: PhotoAngle };
type Keys = { url: string; thumbUrl: string };

/** Photos change only in a draft: anything else has been checked, or is being checked, with them (§ 6.1). */
async function lockDraft(tx: Tx, { sellerId, listingId }: Slot): Promise<void> {
  const listing = await lockOwnListing(tx, sellerId, listingId);
  if (listing.status !== 'draft') throw new ApiError(409, 'invalid_state');
}

/** Before reading megabytes of a body: may this caller change the photo at all? */
export async function assertPhotoEditable(
  prisma: AppPrismaClient,
  actor: RequestActor,
  slot: Slot,
): Promise<void> {
  await withRequestContext(prisma, actor, (tx) => lockDraft(tx, slot));
}

/** The photo of an angle is replaced as a whole; its keys are new, because objects never change (§ 12). */
async function replaceRow(tx: Tx, slot: Slot, photoId: string, keys: Keys, upload: PhotoUpload) {
  await lockDraft(tx, slot);
  const { listingId, angle } = slot;
  const previous = await tx.listingPhoto.findUnique({
    where: { listingId_angle: { listingId, angle } },
    select: { id: true, url: true, thumbUrl: true },
  });
  if (previous) await tx.listingPhoto.delete({ where: { id: previous.id } });
  const photo = await tx.listingPhoto.create({
    data: {
      id: photoId,
      listingId,
      angle,
      position: PhotoAngle.options.indexOf(angle),
      ...keys,
      width: upload.full.width,
      height: upload.full.height,
      byteSize: upload.full.bytes.length,
      sha256: upload.full.sha256,
    },
  });
  return { photo, previous };
}

type Deps = { prisma: AppPrismaClient; bucket: R2Bucket; publicApiUrl: string };

/**
 * `PUT /listings/{id}/photos/{angle}`. R2 and the database share no
 * transaction, so the order keeps every visible state whole: new objects
 * first, then the row, and the old objects only after the commit. Whatever
 * fails in between leaves the previous photo as it was.
 */
export async function saveListingPhoto(
  { prisma, bucket, publicApiUrl }: Deps,
  actor: RequestActor,
  slot: Slot,
  upload: PhotoUpload,
): Promise<{ photo: ListingPhoto; replacedKeys: string[] }> {
  const photoId = crypto.randomUUID();
  const keys = {
    url: `listings/${slot.listingId}/${photoId}.jpg`,
    thumbUrl: `listings/${slot.listingId}/${photoId}_t.jpg`,
  };
  try {
    await Promise.all([
      putPhoto(bucket, keys.url, upload.full),
      putPhoto(bucket, keys.thumbUrl, upload.thumb),
    ]);
  } catch (error) {
    await removeObjects(bucket, Object.values(keys));
    throw error;
  }
  try {
    const { photo, previous } = await withRequestContext(prisma, actor, (tx) =>
      replaceRow(tx, slot, photoId, keys, upload),
    );
    return {
      photo: toPhoto(photo, publicApiUrl),
      replacedKeys: previous ? [previous.url, previous.thumbUrl] : [],
    };
  } catch (error) {
    if (error instanceof ApiError) await removeObjects(bucket, Object.values(keys));
    // Otherwise the COMMIT may have gone through although its answer got lost:
    // an invisible leftover is better than a row without its photo.
    else log('warn', { event: 'media_maybe_orphaned', count: 2 });
    throw error;
  }
}

/** `DELETE /listings/{id}/photos/{angle}`; returns the keys to remove from R2 after the commit. */
export async function deleteListingPhoto(tx: Tx, slot: Slot): Promise<string[]> {
  await lockDraft(tx, slot);
  const { listingId, angle } = slot;
  const photo = await tx.listingPhoto.findUnique({
    where: { listingId_angle: { listingId, angle } },
    select: { id: true, url: true, thumbUrl: true },
  });
  if (!photo) throw new ApiError(404, 'not_found');
  await tx.listingPhoto.delete({ where: { id: photo.id } });
  return [photo.url, photo.thumbUrl];
}
