import { z } from 'zod';
import { settleIntent, type Outcome, type PaymentDeps } from '../checkout/settle.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { quietly } from '../notify/delivery.ts';
import { log } from '../security/log.ts';
import { PaymentProviderError, toIntent } from './client.ts';
import type { StripeEvent } from './webhook.ts';

const IntentObject = z.object({ id: z.string() });
const Charge = z.object({ payment_intent: z.string().nullable() });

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

/**
 * Refunds are ours: written before or right after we ask for them. One made
 * in the Dashboard of Stripe has not touched the orders and the wallet of the
 * seller, and a person has to know.
 */
const checkRefund: Handler = {
  intentIdOf: (object) => Charge.parse(object).payment_intent,
  handle: ({ prisma }, { id, data }) =>
    withSystemContext(prisma, async (tx) => {
      const paymentIntentId = Charge.parse(data.object).payment_intent;
      const payment =
        paymentIntentId === null
          ? null
          : await tx.payment.findUnique({ where: { stripePaymentIntentId: paymentIntentId } });
      if (payment?.status === 'succeeded') {
        log('warn', { event: 'refund_outside_app', paymentId: payment.id, paymentIntentId });
      }
      await markProcessed(tx, id);
    }),
};

const HANDLERS: Partial<Record<string, Handler>> = {
  'payment_intent.succeeded': settle,
  'payment_intent.processing': settle,
  'payment_intent.canceled': settle,
  'payment_intent.payment_failed': onlyLog,
  'charge.refunded': checkRefund,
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
