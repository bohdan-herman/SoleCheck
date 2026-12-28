import { czkToStripeAmount } from '@solecheck/domain';
import { z } from 'zod';
import type { PaymentIntentStatus as PaymentStatus } from '../../generated/prisma/client.ts';
import { settleIntent, type Outcome, type PaymentDeps } from '../checkout/settle.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { quietly } from '../notify/delivery.ts';
import { log } from '../security/log.ts';
import { PaymentProviderError, toIntent } from './client.ts';
import type { StripeEvent } from './webhook.ts';

const IntentObject = z.object({ id: z.string() });
/** `amount_refunded`: everything that has gone back until now, in hellers. */
const Charge = z.object({ payment_intent: z.string().nullable(), amount_refunded: z.number().int() });
const FailedRefund = z.object({
  payment_intent: z.string().nullable(),
  metadata: z.object({ order_id: z.uuid().optional().catch(undefined) }).nullish(),
  failure_reason: z.string().nullish(),
});

type Handler = {
  intentIdOf: (object: unknown) => string | null;
  /** Marks the event as processed in the transaction of its effect. */
  handle: (deps: PaymentDeps, event: StripeEvent) => Promise<unknown>;
};

/** What is worth remembering about an event that has had no effect though it should have. */
const errorOf = (outcome: Outcome) => (outcome === 'mismatch' || outcome === 'unknown' ? outcome : null);

async function markProcessed(tx: Tx, eventId: string, error: string | null = null): Promise<void> {
  await tx.stripeEvent.update({ where: { id: eventId }, data: { processedAt: new Date(), error } });
}

const settle: Handler = {
  intentIdOf: (object) => IntentObject.parse(object).id,
  handle: (deps, { id, data }) =>
    settleIntent(deps, toIntent(data.object), (tx, outcome) => markProcessed(tx, id, errorOf(outcome))),
};

/** A declined card: the buyer sees it in the PaymentSheet and may try another one, so nothing changes here. */
const onlyLog: Handler = {
  intentIdOf: (object) => IntentObject.parse(object).id,
  handle: ({ prisma }, { id }) => withSystemContext(prisma, (tx) => markProcessed(tx, id)),
};

/** What we have given back of a payment, or are just giving back, in hellers. */
async function refundedHere(tx: Tx, paymentId: string): Promise<number> {
  const { _sum } = await tx.order.aggregate({
    where: { paymentId, OR: [{ paymentStatus: 'refunded' }, { refundStartedAt: { not: null } }] },
    _sum: { totalCzk: true },
  });
  return czkToStripeAmount(_sum.totalCzk ?? 0);
}

const WAS_PAID: readonly PaymentStatus[] = ['succeeded', 'partially_refunded', 'refunded'];

/**
 * Refunds are ours: an order is marked before we ask for one, so all that has
 * gone back is on our orders. More than that was given back in the Dashboard
 * of Stripe; it has not touched the orders and the wallet of the seller, and a
 * person has to know.
 */
const checkRefund: Handler = {
  intentIdOf: (object) => Charge.parse(object).payment_intent,
  handle: ({ prisma }, { id, data }) =>
    withSystemContext(prisma, async (tx) => {
      const { payment_intent: paymentIntentId, amount_refunded: amount } = Charge.parse(data.object);
      const payment =
        paymentIntentId === null
          ? null
          : await tx.payment.findUnique({ where: { stripePaymentIntentId: paymentIntentId } });
      if (payment && WAS_PAID.includes(payment.status) && amount > (await refundedHere(tx, payment.id))) {
        log('warn', { event: 'refund_outside_app', paymentId: payment.id, paymentIntentId });
      }
      await markProcessed(tx, id);
    }),
};

/**
 * A refund Stripe has accepted and the bank has not: the money is with us
 * again, while the order says it was given back. Rare, and up to a person.
 */
const reportFailedRefund: Handler = {
  intentIdOf: (object) => FailedRefund.parse(object).payment_intent,
  handle: async ({ prisma }, { id, data }) => {
    const refund = FailedRefund.parse(data.object);
    log('error', {
      event: 'refund_failed',
      paymentIntentId: refund.payment_intent ?? undefined,
      orderId: refund.metadata?.order_id,
      errorCode: refund.failure_reason ?? undefined,
    });
    await withSystemContext(prisma, (tx) => markProcessed(tx, id, 'refund_failed'));
  },
};

const HANDLERS: Partial<Record<string, Handler>> = {
  'payment_intent.succeeded': settle,
  'payment_intent.processing': settle,
  'payment_intent.canceled': settle,
  'payment_intent.payment_failed': onlyLog,
  'charge.refunded': checkRefund,
  'refund.failed': reportFailedRefund,
};

/** The class and the code of a failure; a message could quote a person's data. */
function failureName(error: unknown): string {
  if (error instanceof PaymentProviderError) return `PaymentProviderError ${error.providerCode}`;
  return error instanceof Error ? error.name : 'unknown';
}

/**
 * One delivery of an event (architecture.md § 7.2). Stripe repeats it until it
 * hears 200, so an event done before is left alone, and one that has failed is
 * done again. Throws when it should come again.
 */
export async function handleEvent(deps: PaymentDeps, event: StripeEvent): Promise<void> {
  const { id, type } = event;
  const handler = HANDLERS[type];
  if (event.livemode) log('error', { event: 'stripe_live_event_ignored', eventType: type });
  if (!handler || event.livemode) return;
  const paymentIntentId = handler.intentIdOf(event.data.object);
  log('info', { event: 'stripe_event', eventType: type, paymentIntentId: paymentIntentId ?? undefined });

  const { processedAt } = await withSystemContext(deps.prisma, async (tx) => {
    await tx.stripeEvent.createMany({ data: [{ id, type, paymentIntentId }], skipDuplicates: true });
    return tx.stripeEvent.findUniqueOrThrow({ where: { id } });
  });
  if (processedAt !== null) return;
  try {
    await handler.handle(deps, event);
  } catch (error) {
    await quietly('stripe_event_failure', async () => {
      await withSystemContext(deps.prisma, (tx) =>
        tx.stripeEvent.update({ where: { id }, data: { error: failureName(error) } }),
      );
    });
    throw error;
  }
}
