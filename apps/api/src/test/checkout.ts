import { CheckoutSession, type CheckoutInput, type PaymentIntentStatus } from '@solecheck/contracts';
import type { AppPrismaClient } from '../server/db/client.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { callApi } from './api.ts';
import { randomIp } from './auth.ts';
import { bodyOf } from './chat.ts';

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

export const RECIPIENT = { name: 'Jana Testovací', phone: '+420777123456', email: 'jana@example.test' };
export const SHIPPING = {
  method: 'zasilkovna',
  pointId: '12345',
  pointLabel: 'Z-BOX Praha 6, Evropská 120',
} as const;

type Purchase = Partial<CheckoutInput> & { key?: string };

/** `POST /checkout` as the app sends it; a new key unless given. */
export function buy(
  token: string,
  listingIds: string[],
  { key, ...input }: Purchase = {},
): Promise<Response> {
  return callApi('/api/v1/checkout', {
    method: 'POST',
    headers: {
      'cf-connecting-ip': randomIp(),
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      'idempotency-key': key ?? crypto.randomUUID(),
    },
    body: JSON.stringify({ listingIds, shipping: SHIPPING, recipient: RECIPIENT, ...input }),
  });
}

/** A checkout that has to succeed; the answer matches api.yaml. */
export async function bought(
  token: string,
  listingIds: string[],
  purchase?: Purchase,
): Promise<CheckoutSession> {
  const res = await buy(token, listingIds, purchase);
  return CheckoutSession.parse(await bodyOf(res, 'post', '/checkout', 201));
}

/** Everything the database knows about a payment. */
export function stateOf(prisma: AppPrismaClient, paymentId: string) {
  return withSystemContext(prisma, async (tx) => {
    const { orders, ...payment } = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: { orders: { orderBy: { number: 'asc' }, include: { items: true } } },
    });
    const listingIds = orders.flatMap(({ items }) => items.map(({ listingId }) => listingId));
    const listings = await tx.listing.findMany({ where: { id: { in: listingIds } }, orderBy: { id: 'asc' } });
    return { payment, orders, listings };
  });
}

/** The time of a reservation has passed. */
export async function runOut(prisma: AppPrismaClient, paymentId: string): Promise<void> {
  const past = new Date(Date.now() - 1_000);
  await withSystemContext(prisma, async (tx) => {
    await tx.payment.update({ where: { id: paymentId }, data: { expiresAt: past } });
    await tx.listing.updateMany({ where: { reservedPaymentId: paymentId }, data: { reservedUntil: past } });
  });
}
