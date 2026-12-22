import type { AiCheck } from '@solecheck/contracts';
import { PHOTO_ANGLES } from '@solecheck/domain';
import { writeAudit } from '../admin/audit.ts';
import type { AiConfig } from '../ai/config.ts';
import { assertSubmitQuota } from '../ai/quota.ts';
import { toAiCheck } from '../catalog/ai-check.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { lockOwnListing } from './own-listing.ts';
import { transitionListing } from './transition.ts';

/**
 * `POST /listings/{id}/submit`: draft → checking with a queued check. The
 * caller sends the queue message after the commit, never before it.
 */
export async function submitListing(
  tx: Tx,
  sellerId: string,
  listingId: string,
  { modelId, modelVersion, dailyCap }: Pick<AiConfig, 'modelId' | 'modelVersion' | 'dailyCap'>,
): Promise<AiCheck> {
  const listing = await lockOwnListing(tx, sellerId, listingId);
  if (listing.status !== 'draft') throw new ApiError(409, 'invalid_state');
  if (listing.sizeEu === null || listing.condition === null || listing.priceCzk === null) {
    throw new ApiError(422, 'listing_incomplete');
  }
  // One photo per angle is a unique index, so six rows are all six angles.
  if ((await tx.listingPhoto.count({ where: { listingId } })) !== PHOTO_ANGLES.length) {
    throw new ApiError(422, 'photos_incomplete');
  }
  await assertSubmitQuota(tx, sellerId, dailyCap);
  await writeAudit(tx, {
    actorId: sellerId,
    action: 'ai_check.submit',
    targetType: 'listing',
    targetId: listingId,
  });
  if (!(await transitionListing(tx, { listing, to: 'checking', actor: 'seller' }))) {
    throw new ApiError(409, 'invalid_state');
  }
  const check = await tx.aiCheck.create({
    data: { listingId, status: 'queued', modelId, modelVersion },
    omit: { rawOutput: true },
  });
  return toAiCheck(check, false);
}
