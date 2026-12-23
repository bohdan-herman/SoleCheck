import { app } from './app.ts';
import { readConfig } from './config.ts';
import { handleQueue } from './queues/index.ts';
import { giveUpStuckChecks, resendLostChecks } from './server/jobs/ai-checks.ts';
import { removeUnsentImages } from './server/jobs/chat-images.ts';
import { runJobs } from './server/jobs/run.ts';
import { createPushSender } from './server/notify/expo-push.ts';
import { checkPushReceipts } from './server/notify/receipts.ts';
import { RequestServices } from './server/services.ts';

export { UserHub } from './durable/user-hub.ts';

export default {
  fetch: app.fetch,
  queue: handleQueue,
  /** Every 5 minutes; expired reservations, auto-delivery and reconciliation join in M5 and M6. */
  async scheduled(_controller, env) {
    // Also refuses a live key of Stripe, as every request does.
    readConfig(env);
    const services = new RequestServices(env);
    const { prisma, delivery } = services;
    try {
      await runJobs([
        ['give_up_stuck_checks', () => giveUpStuckChecks(delivery)],
        ['resend_lost_checks', () => resendLostChecks(prisma, env.AI_CHECKS_QUEUE)],
        [
          'push_receipts',
          () => checkPushReceipts({ prisma, cache: env.CACHE, sender: createPushSender(env) }),
        ],
        ['remove_unsent_images', () => removeUnsentImages({ prisma, bucket: env.MEDIA, cache: env.CACHE })],
      ]);
    } finally {
      await services.dispose();
    }
  },
} satisfies ExportedHandler<Env>;
