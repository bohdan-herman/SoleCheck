import type { CheckoutConflict, CheckoutInput } from '@solecheck/contracts';
import { isPayable, platformFeeCzk, type SellerGroup } from '@solecheck/domain';
import { z } from 'zod';
import type { RuntimeConfig } from '../../config.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { idempotently } from '../security/idempotency.ts';
import { cancelPayment } from './cancel.ts';
import { readCart, toQuote, type Cart, type Pair } from './cart.ts';
import type { PaymentDeps } from './settle.ts';

export type CheckoutDeps = PaymentDeps & {
  config: RuntimeConfig;
  defer: (work: Promise<unknown>) => void;
};
export type CheckoutRequest = { buyerId: string; key: string; input: CheckoutInput };

/** Only the id: the answer has personal data and the client secret, which are read again every time. */
const Reserved = z.object({ paymentId: z.uuid() });

/** Somebody who opens the same checkout on two devices may take the pairs from themselves a few times. */
const MAX_ATTEMPTS = 3;

/** The transaction must not go on: these unfinished payments of the buyer have the pairs. */
class HeldByOwnPayment extends Error {
  override readonly name = 'HeldByOwnPayment';
  constructor(readonly paymentIds: readonly string[]) {
    super('the pairs are held by an unfinished payment of the same buyer');
  }
}

const unique = (ids: readonly (string | null)[]) => [...new Set(ids.filter((id) => id !== null))];
const pairsOf = ({ groups }: Cart): Pair[] => groups.flatMap(({ pairs }) => pairs);

/** 409 with what the app needs to show the cart as it is now. */
async function conflict(tx: Tx, cart: Cart, publicApiUrl: string): Promise<ApiError> {
  const { unavailable } = cart;
  const isOwn = unavailable.length > 0 && unavailable.every(({ reason }) => reason === 'own_listing');
  const [paymentId] = unique(unavailable.map(({ ownPaymentId }) => ownPaymentId));
  const details: CheckoutConflict = {
    listingIds: unavailable.map(({ listingId }) => listingId),
    quote: await toQuote(tx, cart, publicApiUrl),
    ...(paymentId === undefined ? {} : { paymentId }),
  };
  return new ApiError(409, isOwn ? 'own_listing' : 'listing_unavailable', undefined, details);
}

/** Of several checkouts of a pair only the first gets past this line; the others then see its reservation. */
async function lockListings(tx: Tx, listingIds: readonly string[]): Promise<void> {
  await tx.$queryRaw`
    select 1 from public.listings where id = any(${[...listingIds]}::uuid[]) order by id for update`;
}

async function createOrder(
  tx: Tx,
  { buyerId, input }: CheckoutRequest,
  { paymentId, group, feeBps }: { paymentId: string; group: SellerGroup<Pair>; feeBps: number },
): Promise<void> {
  const { shipping, recipient } = input;
  await tx.order.create({
    data: {
      buyerId,
      sellerId: group.sellerId,
      paymentId,
      itemsCzk: group.itemsCzk,
      shippingCzk: group.shippingCzk,
      totalCzk: group.totalCzk,
      feeCzk: platformFeeCzk(group.itemsCzk, feeBps),
      shippingMethod: shipping.method,
      shippingAddress: shipping.pointLabel,
      shippingPointId: shipping.pointId,
      recipientName: recipient.name,
      recipientPhone: recipient.phone,
      recipientEmail: recipient.email,
      items: {
        create: group.pairs.map(({ id, priceCzk, brand, model, colorway }) => ({
          listingId: id,
          priceCzk,
          brand,
          model,
          colorway,
        })),
      },
    },
  });
}

/** Writes the payment on the pairs, which are locked; the condition repeats what has just been checked. */
async function reservePairs(
  tx: Tx,
  {
    pairs,
    paymentId,
    expiresAt,
    buyerId,
  }: { pairs: Pair[]; paymentId: string; expiresAt: Date; buyerId: string },
): Promise<void> {
  const reserved = await tx.$executeRaw`
    update public.listings
    set reserved_payment_id = ${paymentId}::uuid, reserved_until = ${expiresAt}, updated_at = now()
    where id = any(${pairs.map(({ id }) => id)}::uuid[]) and status = 'active'
      and seller_id <> ${buyerId}::uuid and (reserved_until is null or reserved_until <= now())`;
  if (reserved !== pairs.length) throw new Error('a locked pair could not be reserved');
}

/** Payment, orders and reservation in one transaction; prices only from the listings (architecture.md § 7.2). */
async function createPayment(
  tx: Tx,
  request: CheckoutRequest,
  config: RuntimeConfig,
): Promise<{ paymentId: string; overtaken: string[] }> {
  const { buyerId, key, input } = request;
  const { SHIPPING_FEE_CZK, RESERVATION_MINUTES, PLATFORM_FEE_BPS, PUBLIC_API_URL } = config;
  await lockListings(tx, input.listingIds);
  const cart = await readCart(tx, input.listingIds, { buyerId, shippingFeeCzk: SHIPPING_FEE_CZK });
  const { expectedTotalCzk = cart.totalCzk } = input;
  if (cart.unavailable.length > 0 || cart.totalCzk !== expectedTotalCzk) {
    throw await conflict(tx, cart, PUBLIC_API_URL);
  }
  if (!isPayable(cart.totalCzk)) throw new ApiError(409, 'payment_too_large');
  const pairs = pairsOf(cart);
  const isOwnUnpaid = ({ ownPaymentStatus }: Pair) => ownPaymentStatus === 'requires_payment';
  const own = unique(pairs.filter(isOwnUnpaid).map(({ ownPaymentId }) => ownPaymentId));
  if (own.length > 0) throw new HeldByOwnPayment(own);

  const [clock] = await tx.$queryRaw<{ expiresAt: Date }[]>`
    select now() + make_interval(mins => ${RESERVATION_MINUTES}::int) as "expiresAt"`;
  if (!clock) throw new Error('the database has no clock');
  const { expiresAt } = clock;
  const { id: paymentId } = await tx.payment.create({
    data: { buyerId, amountCzk: cart.totalCzk, status: 'requires_payment', expiresAt, idempotencyKey: key },
  });
  for (const group of cart.groups) {
    await createOrder(tx, request, { paymentId, group, feeBps: PLATFORM_FEE_BPS });
  }
  await reservePairs(tx, { pairs, paymentId, expiresAt, buyerId });
  return { paymentId, overtaken: unique(pairs.map(({ reservedPaymentId }) => reservedPaymentId)) };
}

/** The buyer starts again: the earlier attempt makes way, unless its money is already moving. */
async function makeWay(deps: CheckoutDeps, { input }: CheckoutRequest, paymentIds: readonly string[]) {
  for (const paymentId of paymentIds) {
    if ((await cancelPayment(deps, paymentId, 'buyer_cancelled')) === 'canceled') continue;
    const details: CheckoutConflict = { listingIds: input.listingIds, paymentId };
    throw new ApiError(409, 'listing_unavailable', undefined, details);
  }
}

async function reserveOnce(deps: CheckoutDeps, request: CheckoutRequest): Promise<string> {
  const { buyerId, key, input } = request;
  let overtaken: string[] = [];
  const { paymentId } = await withSystemContext(deps.prisma, (tx) =>
    idempotently(tx, { userId: buyerId, key, route: 'POST /checkout', input }, Reserved, async () => {
      // The key itself is forgotten after a day (§ 5.16), the payment made with it is not.
      const made = await tx.payment.findUnique({
        where: { buyerId_idempotencyKey: { buyerId, idempotencyKey: key } },
        select: { id: true },
      });
      if (made) return { paymentId: made.id };
      const created = await createPayment(tx, request, deps.config);
      overtaken = created.overtaken;
      return { paymentId: created.paymentId };
    }),
  );
  // Whoever had these pairs until their time ran out must not be able to pay for them any more. If it fails, Cron
  // cancels them, and a payment that gets through is refunded.
  if (overtaken.length > 0) {
    deps.defer(Promise.allSettled(overtaken.map((id) => cancelPayment(deps, id, 'payment_expired'))));
  }
  return paymentId;
}

/** Reserves the pairs for a new payment, or finds the one this key has made before. */
export async function reserve(deps: CheckoutDeps, request: CheckoutRequest): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await reserveOnce(deps, request);
    } catch (error) {
      if (!(error instanceof HeldByOwnPayment)) throw error;
      // Never the last thing to do: whoever cancels an attempt tries again, so one of them always stays.
      if (attempt === MAX_ATTEMPTS) {
        throw new ApiError(409, 'listing_unavailable', undefined, { listingIds: request.input.listingIds });
      }
      await makeWay(deps, request, error.paymentIds);
    }
  }
}
