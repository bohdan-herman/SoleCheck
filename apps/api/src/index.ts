import { app } from './app.ts';
import { readConfig } from './config.ts';
import { handleQueue } from './queues/index.ts';
import { finishRefunds } from './server/checkout/refund.ts';
import { giveUpStuckChecks, resendLostChecks } from './server/jobs/ai-checks.ts';
import { autoDeliver, releaseHeldFunds } from './server/jobs/auto-deliver.ts';
import { removeUnsentImages } from './server/jobs/chat-images.ts';
import { expireReservations } from './server/jobs/expire-reservations.ts';
import { reconcileLedger } from './server/jobs/reconcile-ledger.ts';
import { runJobs } from './server/jobs/run.ts';
import { createPushSender } from './server/notify/expo-push.ts';
import { checkPushReceipts } from './server/notify/receipts.ts';
import { RequestServices } from './server/services.ts';

export { UserHub } from './durable/user-hub.ts';

export default {
  fetch: app.fetch,
  queue: handleQueue,
  /** Every 5 minutes; a job that has less to do keeps track of that itself. */
  async scheduled(_controller, env) {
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
        [
          'push_receipts',
          () => checkPushReceipts({ prisma, cache: env.CACHE, sender: createPushSender(env) }),
        ],
        ['remove_unsent_images', () => removeUnsentImages({ prisma, bucket: env.MEDIA, cache: env.CACHE })],
        ['reconcile_ledger', () => reconcileLedger(prisma)],
      ]);
    } finally {
      await services.dispose();
    }
  },
} satisfies ExportedHandler<Env>;
