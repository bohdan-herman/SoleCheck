import { app } from './app.ts';
import { readConfig } from './config.ts';
import { handleQueue } from './queues/index.ts';
import { finishRefunds } from './server/checkout/refund.ts';
import { giveUpStuckChecks, resendLostChecks } from './server/jobs/ai-checks.ts';
import { autoDeliver, releaseHeldFunds } from './server/jobs/auto-deliver.ts';
import { expireReservations } from './server/jobs/expire-reservations.ts';
import { EXPIRING_TABLES, removeExpiredRows } from './server/jobs/expired-rows.ts';
import { removeOrphanedMedia } from './server/jobs/orphaned-media.ts';
import { reconcileLedger } from './server/jobs/reconcile-ledger.ts';
import { runJobs, type Job } from './server/jobs/run.ts';
import { createPushSender } from './server/notify/expo-push.ts';
import { checkPushReceipts } from './server/notify/receipts.ts';
import { errorFields } from './server/security/error-code.ts';
import { log } from './server/security/log.ts';
import { RequestServices } from './server/services.ts';

export { UserHub } from './durable/user-hub.ts';

/** Every 5 minutes; a job that has less to do keeps track of that itself. */
async function runCron(env: Env): Promise<void> {
  // Also refuses a live key of Stripe, as every request does.
  const config = readConfig(env);
  const services = new RequestServices(env);
  const { prisma, delivery } = services;
  const orders = services.orders(config);
  try {
    await runJobs([
      ['expire_reservations', () => expireReservations(prisma, () => services.payments)],
      ['finish_refunds', () => finishRefunds(orders)],
      ['auto_deliver', () => autoDeliver(orders)],
      ['release_held_funds', () => releaseHeldFunds(orders)],
      ['give_up_stuck_checks', () => giveUpStuckChecks(delivery)],
      ['resend_lost_checks', () => resendLostChecks(prisma, env.AI_CHECKS_QUEUE)],
      ['push_receipts', () => checkPushReceipts({ prisma, cache: env.CACHE, sender: createPushSender(env) })],
      ['reconcile_ledger', () => reconcileLedger(prisma)],
      ...EXPIRING_TABLES.map((name): Job => [
        `remove_expired_${name}`,
        () => removeExpiredRows({ prisma, cache: env.CACHE }, name),
      ]),
      ['remove_orphaned_media', () => removeOrphanedMedia({ prisma, bucket: env.MEDIA, cache: env.CACHE })],
    ]);
  } finally {
    await services.dispose();
  }
}

export default {
  fetch: app.fetch,
  queue: handleQueue,
  async scheduled(_controller, env) {
    try {
      await runCron(env);
    } catch (error) {
      // Not thrown on: Cloudflare would log the whole error (architecture.md § 13.5).
      log('error', { event: 'cron_failed', ...errorFields(error) });
    }
  },
} satisfies ExportedHandler<Env>;
