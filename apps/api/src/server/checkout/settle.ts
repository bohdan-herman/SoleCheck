import { czkToStripeAmount } from '@solecheck/domain';
import type { Order, Payment } from '../../generated/prisma/client.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { transitionListing } from '../listings/transition.ts';
import { log } from '../security/log.ts';
import { STRIPE_CURRENCY, type Intent, type StripeGateway } from '../stripe/client.ts';
import { postSales } from '../wallet/sales.ts';
import { endUnpaid, lockPairs, releasePairs } from './unpaid.ts';

/** What people are told about, once it is committed. */
export type PaymentChange = { paymentId: string; outcome: 'sold' | 'refunded' | 'canceled' };

export type PaymentDeps = {
  prisma: AppPrismaClient;
  stripe: StripeGateway;
  /** Called once for every change, after its commit, by whoever has made it. */
  onChange: (change: PaymentChange) => void;
};

export type Outcome =
  | PaymentChange['outcome']
  | 'processing'
  /** Nothing new: a repeated or late event, or a payment still waiting for the buyer. */
  | 'unchanged'
  /** No payment of ours has this intent. */
  | 'unknown'
  /** The intent says it is of our payment, but the amount, the currency or the ids disagree. */
  | 'mismatch';

/** In the same transaction as the effect, so that neither is there without the other. */
export type RecordOutcome = (tx: Tx, outcome: Outcome) => Promise<void>;

/** How long a payment being processed keeps its pairs; the bank decides, not the buyer. */
const PROCESSING_HOLD_MINUTES = 60;

/** The payment of an intent, locked: of several handlers of the same payment only one works at a time. */
async function lockPayment(tx: Tx, intentId: string): Promise<Payment | null> {
  await tx.$queryRaw`select 1 from public.payments where stripe_payment_intent_id = ${intentId} for update`;
  return tx.payment.findUnique({ where: { stripePaymentIntentId: intentId } });
}

function agrees(payment: Payment, intent: Intent): boolean {
  const expected = czkToStripeAmount(payment.amountCzk);
  return (
    intent.paymentId === payment.id &&
    intent.currency === STRIPE_CURRENCY &&
    intent.amount === expected &&
    (intent.status !== 'succeeded' || intent.amountReceived === expected)
  );
}

/**
 * The time on K4 does not change, but nobody may take the pairs, or change
 * them, while the bank decides. Every further look at a payment that is still
 * being processed prolongs that, so it lasts as long as the bank needs.
 */
async function holdForBank(tx: Tx, payment: Payment): Promise<Outcome> {
  if (payment.status !== 'requires_payment' && payment.status !== 'processing') return 'unchanged';
  await lockPairs(tx, payment.id);
  await tx.$executeRaw`
    update public.listings
    set reserved_until = greatest(reserved_until, now() + make_interval(mins => ${PROCESSING_HOLD_MINUTES}::int))
    where reserved_payment_id = ${payment.id}::uuid`;
  if (payment.status === 'processing') return 'unchanged';
  await tx.payment.update({ where: { id: payment.id }, data: { status: 'processing' } });
  return 'processing';
}

/** Every pair of the orders goes to its order; the listings are locked and still this payment's. */
async function sell(tx: Tx, payment: Payment, orders: readonly Order[]): Promise<void> {
  const paidAt = new Date();
  await tx.payment.update({ where: { id: payment.id }, data: { status: 'succeeded' } });
  const items = await tx.orderItem.findMany({
    where: { orderId: { in: orders.map(({ id }) => id) } },
    include: { listing: { select: { id: true, status: true, version: true } } },
  });
  for (const { listing, orderId } of items) {
    const data = { soldOrderId: orderId };
    if (!(await transitionListing(tx, { listing, to: 'sold', actor: 'system', data }))) {
      throw new Error('a reserved pair could not be sold');
    }
  }
  const { count } = await tx.order.updateMany({
    where: { paymentId: payment.id, status: 'new', paymentStatus: 'pending' },
    data: { paymentStatus: 'paid', paidAt },
  });
  if (count !== orders.length) throw new Error('an order of a paid payment could not be paid');
  await postSales(tx, orders);
}

/**
 * The buyer has paid. Whoever still holds every pair gets them, however late
 * the news is; if even one is gone, `lost`: there is no such thing as a part
 * of a payment, all of it goes back (architecture.md § 7.2).
 */
async function succeed(tx: Tx, payment: Payment): Promise<Outcome | 'lost'> {
  if (payment.status !== 'requires_payment' && payment.status !== 'processing') {
    return payment.status === 'canceled' ? 'lost' : 'unchanged';
  }
  const pairs = await lockPairs(tx, payment.id);
  const held = await tx.listing.count({
    where: { id: { in: pairs }, status: 'active', reservedPaymentId: payment.id },
  });
  if (pairs.length === 0 || held !== pairs.length) return 'lost';
  await sell(tx, payment, await tx.order.findMany({ where: { paymentId: payment.id } }));
  return 'sold';
}

async function apply(tx: Tx, payment: Payment, intent: Intent): Promise<Outcome | 'lost'> {
  switch (intent.status) {
    case 'succeeded':
      return succeed(tx, payment);
    case 'processing':
      return holdForBank(tx, payment);
    case 'canceled':
      return (await endUnpaid(tx, payment.id, intent.cancelReason)) ? 'canceled' : 'unchanged';
    default:
      return 'unchanged';
  }
}

/** After Stripe has given the money back: none of the orders has ever been a sale, so the ledger has nothing. */
async function recordRefund(tx: Tx, paymentId: string): Promise<Outcome> {
  const { count } = await tx.payment.updateMany({
    where: { id: paymentId, status: { in: ['requires_payment', 'processing', 'canceled'] } },
    data: { status: 'refunded' },
  });
  if (count === 0) return 'unchanged';
  await releasePairs(tx, paymentId);
  const now = new Date();
  await tx.order.updateMany({
    where: { paymentId, paymentStatus: 'pending' },
    data: {
      status: 'cancelled',
      paymentStatus: 'refunded',
      cancelReason: 'listing_unavailable',
      cancelledAt: now,
      refundedAt: now,
    },
  });
  return 'refunded';
}

/** An intent that is not of any payment as we know it. */
async function classifyStranger(tx: Tx, { paymentId }: Intent): Promise<Outcome> {
  if (paymentId === null || !/^[\da-f-]{36}$/.test(paymentId)) return 'unknown';
  const claimed = await tx.payment.findUnique({
    where: { id: paymentId },
    select: { stripePaymentIntentId: true },
  });
  return claimed && claimed.stripePaymentIntentId !== null ? 'mismatch' : 'unknown';
}

type Decision = { outcome: 'lost'; paymentId: string } | { outcome: Outcome; paymentId: string | null };

async function decide(tx: Tx, intent: Intent): Promise<Decision> {
  const payment = await lockPayment(tx, intent.id);
  if (!payment) return { outcome: await classifyStranger(tx, intent), paymentId: null };
  const { id: paymentId } = payment;
  return { outcome: agrees(payment, intent) ? await apply(tx, payment, intent) : 'mismatch', paymentId };
}

/** An intent we cannot use is a mistake of ours or of somebody at Stripe: nothing is sold, and a person has to look. */
function logRefusal(
  outcome: 'mismatch' | 'unknown',
  paymentIntentId: string,
  paymentId: string | null,
): void {
  if (outcome === 'unknown') log('warn', { event: 'payment_unknown', paymentIntentId });
  else log('error', { event: 'payment_mismatch', paymentIntentId, paymentId: paymentId ?? undefined });
}

/**
 * Brings a payment in line with its PaymentIntent (architecture.md § 7.2).
 * The webhook, the reconciliation of `GET /payments/{id}`, a cancellation and
 * Cron all come here, in any order, more than once and at the same time: each
 * step happens once and the payment never goes back.
 */
export async function settleIntent(
  { prisma, stripe, onChange }: PaymentDeps,
  intent: Intent,
  record: RecordOutcome = () => Promise.resolve(),
): Promise<Outcome> {
  let decision = await withSystemContext(prisma, async (tx) => {
    const made = await decide(tx, intent);
    if (made.outcome !== 'lost') await record(tx, made.outcome);
    return made;
  });
  if (decision.outcome === 'lost') {
    const { paymentId } = decision;
    // Outside of the transaction: Stripe may take seconds. Repeated after a failure, it gives the money back once.
    await stripe.refundIntent(intent.id, paymentId);
    decision = await withSystemContext(prisma, async (tx) => {
      const outcome = await recordRefund(tx, paymentId);
      await record(tx, outcome);
      return { outcome, paymentId };
    });
  }
  const { outcome, paymentId } = decision;
  if (outcome === 'mismatch' || outcome === 'unknown') logRefusal(outcome, intent.id, paymentId);
  else if (paymentId !== null && (outcome === 'sold' || outcome === 'refunded' || outcome === 'canceled')) {
    onChange({ paymentId, outcome });
  }
  return outcome;
}
