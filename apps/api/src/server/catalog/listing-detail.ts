import type { ListingDetail, ListingPhoto, OtherSize } from '@solecheck/contracts';
import type { ListingPhoto as PhotoRow } from '../../generated/prisma/client.ts';
import type { RequestActor, Tx } from '../db/request-context.ts';
import { mediaUrl } from '../media/keys.ts';
import { ApiError } from '../security/errors.ts';
import { toAiCard, toAiCheck, type AiCheckData } from './ai-check.ts';
import { ProductRow, toProduct } from './products.ts';
import { getPublicProfile } from './public-profile.ts';

export type DetailContext = { actor: RequestActor; publicApiUrl: string };

/** The detail shows a row of sizes, not a catalogue; the full list is one tap away in the filter. */
const MAX_OTHER_SIZES = 50;

export function toPhoto(photo: PhotoRow, publicApiUrl: string): ListingPhoto {
  return {
    id: photo.id,
    angle: photo.angle,
    position: photo.position,
    url: mediaUrl(publicApiUrl, photo.url),
    thumbUrl: mediaUrl(publicApiUrl, photo.thumbUrl),
    width: photo.width,
    height: photo.height,
  };
}

/** Other active listings of the same model; the filled fields are guaranteed by `listings_complete_ck`. */
async function otherSizes(tx: Tx, productId: string, listingId: string): Promise<OtherSize[]> {
  const rows = await tx.listing.findMany({
    where: { productId, status: 'active', id: { not: listingId } },
    orderBy: [{ sizeEu: 'asc' }, { priceCzk: 'asc' }, { id: 'asc' }],
    select: { id: true, sizeEu: true, priceCzk: true, condition: true },
    take: MAX_OTHER_SIZES,
  });
  return rows.flatMap(({ id, sizeEu, priceCzk, condition }) =>
    sizeEu && priceCzk !== null && condition
      ? [{ listingId: id, sizeEu: sizeEu.toNumber(), priceCzk, condition }]
      : [],
  );
}

function latestCheck(tx: Tx, listingId: string): Promise<AiCheckData | null> {
  return tx.aiCheck.findFirst({
    where: { listingId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    omit: { rawOutput: true },
  });
}

/**
 * `GET /listings/{id}`: active and sold listings for everyone, any other
 * status for its seller and admins. Others get the same 404 as for an id that
 * does not exist.
 */
export async function getListingDetail(
  tx: Tx,
  { actor, publicApiUrl }: DetailContext,
  listingId: string,
): Promise<ListingDetail> {
  const isAdmin = actor.kind === 'user' && actor.role === 'admin';
  const viewerId = actor.kind === 'user' ? actor.userId : null;
  const listing = await tx.listing.findFirst({
    where: {
      id: listingId,
      ...(isAdmin
        ? {}
        : {
            OR: [
              { status: { in: ['active', 'sold'] } },
              ...(viewerId === null ? [] : [{ sellerId: viewerId }]),
            ],
          }),
    },
    include: {
      product: { omit: { createdAt: true, updatedAt: true, searchText: true } },
      photos: { orderBy: { position: 'asc' } },
      currentAiCheck: { omit: { rawOutput: true } },
    },
  });
  if (!listing) throw new ApiError(404, 'not_found');

  const isOwn = listing.sellerId === viewerId;
  const isPublished = listing.status === 'active' || listing.status === 'sold';
  const latest = isOwn || isAdmin ? await latestCheck(tx, listingId) : undefined;
  return {
    id: listing.id,
    product: toProduct(ProductRow.parse(listing.product), publicApiUrl),
    seller: await getPublicProfile(tx, listing.sellerId),
    sizeEu: listing.sizeEu?.toNumber() ?? null,
    condition: listing.condition,
    priceCzk: listing.priceCzk,
    saleType: listing.saleType,
    status: listing.status,
    description: listing.description,
    photos: listing.photos.map((photo) => toPhoto(photo, publicApiUrl)),
    aiCard: isPublished ? toAiCard(listing.currentAiCheck) : null,
    ...(latest === undefined ? {} : { latestAiCheck: latest && toAiCheck(latest, isAdmin) }),
    isReserved:
      listing.status === 'active' && listing.reservedUntil !== null && listing.reservedUntil > new Date(),
    isOwn,
    otherSizes: await otherSizes(tx, listing.productId, listing.id),
    version: listing.version,
    publishedAt: listing.publishedAt?.toISOString() ?? null,
    createdAt: listing.createdAt.toISOString(),
  };
}
