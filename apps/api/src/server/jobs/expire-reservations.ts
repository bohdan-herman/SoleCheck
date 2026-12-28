import { z } from 'zod';
import { cancelPayment } from '../checkout/cancel.ts';
import { settleIntent, type PaymentDeps } from '../checkout/settle.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { errorFields } from '../security/error-code.ts';
import { log } from '../security/log.ts';
import { PaymentProviderError } from '../stripe/client.ts';

/** Each of them asks Stripe once or twice; the rest waits for the next run. */
const MAX_PER_RUN = 100;

const Expired = z.array(
  z.object({
    id: z.uuid(),
    status: z.enum(['requires_payment', 'processing']),
    intentId: z.string().nullable(),
  }),
);
type ExpiredPayment = z.infer<typeof Expired>[number];

/**
 * The ones not looked at for the longest time, and from now on they are the
 * last: payments Stripe refuses to end, however many, cannot keep the others
 * waiting. Raw because of the partial index `payments_unfinished_idx`, which
 * needs the statuses as literals.
 */
async function takeExpired(tx: Tx): Promise<ExpiredPayment[]> {
  return Expired.parse(
    await tx.$queryRaw`
      update public.payments set updated_at = now()
      where id in (
        select id from public.payments
        where status in ('requires_payment', 'processing') and expires_at <= now()
        order by updated_at limit ${MAX_PER_RUN} for update skip locked)
      returning id, status, stripe_payment_intent_id as "intentId"`,
  );
}

async function end(deps: PaymentDeps, { id, status, intentId }: ExpiredPayment): Promise<void> {
  if (status === 'processing' && intentId !== null) {
    const intent = await deps.stripe.retrieveIntent(intentId);
    await settleIntent(deps, intent);
    // The bank still decides: its time is not the buyer's.
    if (intent.status === 'processing') return;
  }
  await cancelPayment(deps, id, 'payment_expired');
}

/**
 * Cron: payments whose time is up are canceled at Stripe and their orders end
 * as `payment_expired`. The pairs do not wait for it, a reservation ends by
 * its time (architecture.md § 7.2); this is about money that could still come
 * and about payments whose app or webhook has gone silent.
 */
export async function expireReservations(prisma: AppPrismaClient, deps: () => PaymentDeps): Promise<void> {
  const expired = await withSystemContext(prisma, takeExpired);
  if (expired.length === 0) return;
  // Only now: without a payment there is no need for a key of Stripe.
  const payments = deps();
  for (const payment of expired) {
    try {
      await end(payments, payment);
    } catch (error) {
      log('error', {
        event: 'payment_expiry_failed',
        paymentId: payment.id,
        ...errorFields(error),
      });
      // Stripe is down: the others would only wait for it one after another.
      if (error instanceof PaymentProviderError && error.isOutage) return;
    }
  }
}
