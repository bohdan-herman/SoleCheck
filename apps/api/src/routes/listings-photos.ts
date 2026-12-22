import { PhotoAngle } from '@solecheck/contracts';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import { withRequestContext } from '../server/db/request-context.ts';
import { resourceId } from '../server/http/validate.ts';
import { assertPhotoEditable, deleteListingPhoto, saveListingPhoto } from '../server/listings/photos.ts';
import { removeObjects } from '../server/media/storage.ts';
import { MAX_UPLOAD_BYTES, readPhotoUpload } from '../server/media/upload.ts';
import { ApiError, errorResponse } from '../server/security/errors.ts';
import { apiRateLimit, uploadRateLimit } from '../server/security/rate-limit.ts';

function photoSlot(c: { req: { param(name: 'listingId' | 'angle'): string } }, sellerId: string) {
  const listingId = resourceId(c.req.param('listingId'));
  const angle = PhotoAngle.safeParse(c.req.param('angle'));
  if (!angle.success) throw new ApiError(404, 'not_found');
  return { sellerId, listingId, angle: angle.data };
}

const uploadBodyLimit = bodyLimit({
  maxSize: MAX_UPLOAD_BYTES,
  onError: (c) => errorResponse(c, 413, 'payload_too_large'),
});

/** Who, which listing and how big: all of it before the body is read. */
const editableSlot = createMiddleware<AppEnv, '/:listingId/photos/:angle'>(async (c, next) => {
  const auth = authOf(c);
  await assertPhotoEditable(c.get('services').prisma, actorOf(auth), photoSlot(c, auth.userId));
  await next();
});

/** Photos of a draft (P3): each angle is uploaded, replaced and removed on its own. */
export const listingPhotoRoutes = new Hono<AppEnv>()
  .put(
    '/:listingId/photos/:angle',
    requireAuth,
    uploadRateLimit,
    requirePolicy('listing.manage'),
    editableSlot,
    uploadBodyLimit,
    async (c) => {
      const auth = authOf(c);
      const slot = photoSlot(c, auth.userId);
      const upload = await readPhotoUpload(c.req.raw);
      const deps = {
        prisma: c.get('services').prisma,
        bucket: c.env.MEDIA,
        publicApiUrl: c.get('config').PUBLIC_API_URL,
      };
      const { photo, replacedKeys } = await saveListingPhoto(deps, actorOf(auth), slot, upload);
      c.executionCtx.waitUntil(removeObjects(c.env.MEDIA, replacedKeys));
      return c.json(photo);
    },
  )
  .delete(
    '/:listingId/photos/:angle',
    requireAuth,
    apiRateLimit,
    requirePolicy('listing.manage'),
    async (c) => {
      const auth = authOf(c);
      const slot = photoSlot(c, auth.userId);
      const keys = await withRequestContext(c.get('services').prisma, actorOf(auth), (tx) =>
        deleteListingPhoto(tx, slot),
      );
      c.executionCtx.waitUntil(removeObjects(c.env.MEDIA, keys));
      return c.body(null, 204);
    },
  );
