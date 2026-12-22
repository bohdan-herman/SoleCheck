import type { ListingDetail, ListingInput } from '@solecheck/contracts';
import { getListingDetail, type DetailContext } from '../catalog/listing-detail.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';

export function unknownProduct(): ApiError {
  return new ApiError(400, 'validation_failed', undefined, {
    issues: [{ path: 'productId', message: 'Unknown model' }],
  });
}

/** `POST /listings`: a draft of the caller, as soon as they have chosen a model (P1). */
export async function createListing(
  tx: Tx,
  ctx: DetailContext,
  sellerId: string,
  input: ListingInput,
): Promise<ListingDetail> {
  const product = await tx.product.findUnique({
    where: { id: input.productId },
    select: { isArchived: true },
  });
  if (!product) throw unknownProduct();
  if (product.isArchived) throw new ApiError(422, 'product_archived');
  const { id } = await tx.listing.create({
    data: {
      sellerId,
      productId: input.productId,
      sizeEu: input.sizeEu ?? null,
      condition: input.condition ?? null,
      priceCzk: input.priceCzk ?? null,
      description: input.description ?? null,
      saleType: input.saleType,
    },
    select: { id: true },
  });
  return getListingDetail(tx, ctx, id);
}
