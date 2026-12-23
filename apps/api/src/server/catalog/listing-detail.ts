import { OtherSize, type ListingDetail, type ListingPhoto } from '@solecheck/contracts';
import { z } from 'zod';
import type { ListingPhoto as PhotoRow, Prisma } from '../../generated/prisma/client.ts';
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

/** What the mapper below needs of a listing. */
export const DETAIL_INCLUDE = {
  product: { omit: { createdAt: true, updatedAt: true, searchText: true } },
  photos: { orderBy: { position: 'asc' } },
  currentAiCheck: { omit: { rawOutput: true } },
} as const satisfies Prisma.ListingInclude;

type DetailRow = Prisma.ListingGetPayload<{ include: typeof DETAIL_INCLUDE }>;

const OtherSizeRow = OtherSize.extend({ of: z.uuid() });

/**
 * Other active listings of the same model for each of `listings`; the filled
 * fields are guaranteed by `listings_complete_ck`.
 */
export async function otherSizesOf(
  tx: Tx,
  listings: readonly Pick<DetailRow, 'id' | 'productId'>[],
): Promise<ReadonlyMap<string, OtherSize[]>> {
  const rows = z.array(OtherSizeRow).parse(
    await tx.$queryRaw`
      select t.id as "of", o.*
      from unnest(${listings.map(({ id }) => id)}::uuid[], ${listings.map(({ productId }) => productId)}::uuid[])
             as t(id, product_id)
      cross join lateral (
        select l.id as "listingId", l.size_eu::float8 as "sizeEu", l.price_czk as "priceCzk",
               l.condition::text as condition
        from public.listings l
        where l.product_id = t.product_id and l.status = 'active' and l.id <> t.id
        order by l.size_eu, l.price_czk, l.id
        limit ${MAX_OTHER_SIZES}
      ) o`,
  );
  const byListing = new Map<string, OtherSize[]>(listings.map(({ id }) => [id, []]));
  for (const { of, ...offer } of rows) byListing.get(of)?.push(offer);
  return byListing;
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
    include: DETAIL_INCLUDE,
  });
  if (!listing) throw new ApiError(404, 'not_found');

  const isOwn = listing.sellerId === viewerId;
  const latest = isOwn || isAdmin ? await latestCheck(tx, listingId) : undefined;
  return toListingDetail(listing, {
    publicApiUrl,
    isOwn,
    seller: await getPublicProfile(tx, listing.sellerId),
    otherSizes: (await otherSizesOf(tx, [listing])).get(listingId) ?? [],
    ...(latest === undefined ? {} : { latestAiCheck: latest && toAiCheck(latest, isAdmin) }),
  });
}

type DetailParts = Pick<ListingDetail, 'isOwn' | 'seller' | 'otherSizes' | 'latestAiCheck'> & {
  publicApiUrl: string;
};

/** A row and what was read next to it as api.yaml `ListingDetail`. */
export function toListingDetail(listing: DetailRow, { publicApiUrl, ...parts }: DetailParts): ListingDetail {
  const isPublished = listing.status === 'active' || listing.status === 'sold';
  return {
    id: listing.id,
    product: toProduct(ProductRow.parse(listing.product), publicApiUrl),
    sizeEu: listing.sizeEu?.toNumber() ?? null,
    condition: listing.condition,
    priceCzk: listing.priceCzk,
    saleType: listing.saleType,
    status: listing.status,
    description: listing.description,
    photos: listing.photos.map((photo) => toPhoto(photo, publicApiUrl)),
    aiCard: isPublished ? toAiCard(listing.currentAiCheck) : null,
    isReserved:
      listing.status === 'active' && listing.reservedUntil !== null && listing.reservedUntil > new Date(),
    version: listing.version,
    publishedAt: listing.publishedAt?.toISOString() ?? null,
    createdAt: listing.createdAt.toISOString(),
    ...parts,
  };
}
