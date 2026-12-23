import type { PaymentIntentStatus } from '@solecheck/contracts';
import type { AppPrismaClient } from '../server/db/client.ts';
import { withSystemContext } from '../server/db/request-context.ts';

/** A payment of `buyerId` that holds the pair until `minutes` from now (negative: it held it once). */
export async function holdPair(
  prisma: AppPrismaClient,
  listingId: string,
  buyerId: string,
  { status = 'requires_payment', minutes = 20 }: { status?: PaymentIntentStatus; minutes?: number } = {},
): Promise<string> {
  const reservedUntil = new Date(Date.now() + minutes * 60_000);
  return withSystemContext(prisma, async (tx) => {
    const { id } = await tx.payment.create({
      data: {
        buyerId,
        amountCzk: 2_600,
        status,
        expiresAt: reservedUntil,
        idempotencyKey: crypto.randomUUID(),
      },
    });
    await tx.listing.update({ where: { id: listingId }, data: { reservedPaymentId: id, reservedUntil } });
    return id;
  });
}
