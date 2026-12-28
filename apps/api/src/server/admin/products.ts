import type { Product, ProductInput, ProductPatch } from '@solecheck/contracts';
import { Prisma } from '../../generated/prisma/client.ts';
import { getProduct } from '../catalog/products.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withRequestContext, type RequestActor, type Tx } from '../db/request-context.ts';
import { removeObjects } from '../media/storage.ts';
import { putPhoto, type PhotoVariant } from '../media/upload.ts';
import { ApiError } from '../security/errors.ts';
import { log } from '../security/log.ts';
import { writeAudit } from './audit.ts';

/** The model catalogue for administrators (AD7, AD8). Models are archived, never deleted (D22). */
type AdminContext = { adminId: string; publicApiUrl: string };

/** The database decides, so two administrators adding the same model at once cannot both succeed. */
async function withUniqueSku<T>(write: Promise<T>): Promise<T> {
  try {
    return await write;
  } catch (error) {
    const isTaken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
    throw isTaken ? new ApiError(409, 'sku_taken') : error;
  }
}

const toDate = (day: string | null) => (day === null ? null : new Date(`${day}T00:00:00.000Z`));

const read = (tx: Tx, { publicApiUrl }: AdminContext, productId: string): Promise<Product> =>
  getProduct(tx, { isAdmin: true, publicApiUrl }, productId);

/** Which fields, never their values: the catalogue itself has those. */
const audit = (tx: Tx, { adminId }: AdminContext, action: string, targetId: string, fields?: string[]) =>
  writeAudit(tx, {
    actorId: adminId,
    action,
    targetType: 'product',
    targetId,
    ...(fields ? { data: { fields } } : {}),
  });

/** `POST /admin/products`. */
export async function createProduct(
  tx: Tx,
  ctx: AdminContext,
  { releaseDate = null, ...input }: ProductInput,
): Promise<Product> {
  const { id } = await withUniqueSku(
    tx.product.create({ data: { ...input, releaseDate: toDate(releaseDate) }, select: { id: true } }),
  );
  await audit(tx, ctx, 'product.create', id);
  return read(tx, ctx, id);
}

/** Waits for a change another administrator is just making. */
async function lockProduct(tx: Tx, productId: string): Promise<void> {
  const rows = await tx.$queryRaw<unknown[]>`
    select 1 from public.products where id = ${productId}::uuid for no key update`;
  if (rows.length === 0) throw new ApiError(404, 'not_found');
}

/**
 * `PATCH /admin/products/{id}`, archiving included. Listings show the model as
 * it is now; an order keeps the names it was made with (§ 5.8).
 */
export async function updateProduct(
  tx: Tx,
  ctx: AdminContext,
  productId: string,
  { releaseDate, ...patch }: ProductPatch,
): Promise<Product> {
  await lockProduct(tx, productId);
  const data = {
    ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)),
    ...(releaseDate === undefined ? {} : { releaseDate: toDate(releaseDate) }),
  };
  await withUniqueSku(tx.product.update({ where: { id: productId }, data, select: { id: true } }));
  await audit(tx, ctx, 'product.update', productId, Object.keys(data));
  return read(tx, ctx, productId);
}

export async function assertProduct(tx: Tx, productId: string): Promise<void> {
  if ((await tx.product.count({ where: { id: productId } })) === 0) throw new ApiError(404, 'not_found');
}

type Deps = { prisma: AppPrismaClient; bucket: R2Bucket; actor: RequestActor };

/** `PUT /admin/products/{id}/image`: in the order of `saveListingPhoto`, for the same reasons. */
export async function saveProductImage(
  { prisma, bucket, actor }: Deps,
  ctx: AdminContext,
  productId: string,
  image: PhotoVariant,
): Promise<{ product: Product; replacedKey: string | null }> {
  const key = `products/${productId}/${crypto.randomUUID()}.jpg`;
  try {
    await putPhoto(bucket, key, image);
  } catch (error) {
    await removeObjects(bucket, [key]);
    throw error;
  }
  try {
    return await withRequestContext(prisma, actor, async (tx) => {
      // Locked, so that of two uploads at once the later one knows the photo of the earlier.
      await lockProduct(tx, productId);
      const where = { id: productId };
      const { imageUrl } = await tx.product.findUniqueOrThrow({ where, select: { imageUrl: true } });
      await tx.product.update({ where, data: { imageUrl: key }, select: { id: true } });
      await audit(tx, ctx, 'product.update', productId, ['imageUrl']);
      return { product: await read(tx, ctx, productId), replacedKey: imageUrl };
    });
  } catch (error) {
    if (error instanceof ApiError) await removeObjects(bucket, [key]);
    // Otherwise the COMMIT may have gone through although its answer got lost.
    else log('warn', { event: 'media_maybe_orphaned', count: 1 });
    throw error;
  }
}
