import { z } from 'zod';
import { deliverOrder, lockOrder, type OrderDeps } from '../checkout/fulfil.ts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { errorFields } from '../security/error-code.ts';
import { log } from '../security/log.ts';
import { postRelease } from '../wallet/sales.ts';

/** Each order is a transaction of its own; the rest waits for the next run. */
const MAX_PER_RUN = 100;

const Ids = z.array(z.object({ id: z.uuid() }));

type Work = { event: string; find: (tx: Tx) => Promise<unknown>; act: (tx: Tx, id: string) => Promise<void> };

/** One order after another, so that one that fails keeps none of the others waiting. */
async function forEachOrder(prisma: AppPrismaClient, { event, find, act }: Work): Promise<string[]> {
  const due = Ids.parse(await withSystemContext(prisma, find));
  const done: string[] = [];
  for (const { id } of due) {
    try {
      await withSystemContext(prisma, (tx) => act(tx, id));
      done.push(id);
    } catch (error) {
      // Its buyer or an admin was faster: that is how it should be.
      if (error instanceof ApiError) continue;
      log('error', { event, orderId: id, ...errorFields(error) });
    }
  }
  return done;
}

/**
 * Cron: a buyer who says nothing for `AUTO_DELIVERY_DAYS` after the shipment
 * has their parcel (D2-6), and the seller their money.
 */
export async function autoDeliver({ prisma, config, onChange }: OrderDeps): Promise<void> {
  const { AUTO_DELIVERY_DAYS, WALLET_HOLD_DAYS: holdDays } = config;
  const delivered = await forEachOrder(prisma, {
    event: 'auto_delivery_failed',
    find: (tx) => tx.$queryRaw`
      select id from public.orders
      where status = 'shipped' and refund_started_at is null
        and shipped_at <= now() - make_interval(days => ${AUTO_DELIVERY_DAYS}::int)
      order by shipped_at limit ${MAX_PER_RUN}`,
    act: async (tx, id) => {
      await deliverOrder(tx, await lockOrder(tx, id, null), { actor: 'system', holdDays });
    },
  });
  for (const orderId of delivered) onChange({ orderId, outcome: 'delivered' });
}

/**
 * Cron: money of delivered orders held by `WALLET_HOLD_DAYS`. With 0, as it
 * is, the delivery itself releases it and nothing is left for this job, except
 * for what was still held when somebody has changed the setting.
 */
export async function releaseHeldFunds({ prisma, config }: OrderDeps): Promise<void> {
  await forEachOrder(prisma, {
    event: 'funds_release_failed',
    find: (tx) => tx.$queryRaw`
      select id from public.orders
      where status = 'delivered' and funds_released_at is null
        and delivered_at <= now() - make_interval(days => ${config.WALLET_HOLD_DAYS}::int)
      order by delivered_at limit ${MAX_PER_RUN}`,
    act: async (tx, id) => {
      const order = await lockOrder(tx, id, null);
      if (order.fundsReleasedAt !== null) return;
      await tx.order.update({ where: { id }, data: { fundsReleasedAt: new Date() }, select: { id: true } });
      await postRelease(tx, order);
    },
  });
}
